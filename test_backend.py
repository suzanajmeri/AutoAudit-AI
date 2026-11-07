import os
import pytest
from fastapi.testclient import TestClient
from app.main import app, get_db_connection, validate_gstin_mod36

client = TestClient(app)

@pytest.fixture(autouse=True)
def cleanup_test_data():
    """Ensure QA test vendors are removed before and after each test run."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM invoices WHERE vendor LIKE 'QA Testing%'")
    conn.commit()
    conn.close()
    yield
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM invoices WHERE vendor LIKE 'QA Testing%'")
    conn.commit()
    conn.close()

def test_01_health_check():
    """Verify backend health endpoint."""
    response = client.get("/")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "online"
    assert "AutoAudit AP Engine" in data["system"]

def test_02_gstin_modulus_36_logic():
    """Verify deterministic Modulus-36 check digit algorithm."""
    # Valid Maharashtra GSTIN
    assert validate_gstin_mod36("27AABCU9603R1ZN") is True
    # Tampered checksum character (N -> A)
    assert validate_gstin_mod36("27AABCU9603R1ZA") is False
    # Malformed regex patterns
    assert validate_gstin_mod36("INVALID_GSTIN") is False
    assert validate_gstin_mod36("") is False

def test_03_invoices_list_endpoint():
    """Verify the ledger list endpoint returns valid structure."""
    response = client.get("/api/v1/invoices")
    assert response.status_code == 200
    invoices = response.json()
    assert isinstance(invoices, list)
    assert len(invoices) >= 1
    assert "numericAmount" in invoices[0]
    assert "status" in invoices[0]
    assert "rules" in invoices[0]

def test_04_manual_invoice_creation_and_rules():
    """Verify manual invoice committing and deterministic rule evaluation."""
    payload = {
        "vendor": "QA Testing Enterprise Ltd",
        "amount": 118000.0,
        "gstin": "27AABCU9603R1ZN",
        "po": "PO-TEST-9999",
        "itemDesc": "QA Automated Testing Module",
        "qty": 1
    }
    response = client.post("/api/v1/invoices/manual", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["vendor"] == "QA Testing Enterprise Ltd"
    assert data["status"] == "Approved"
    assert data["numericAmount"] == 118000.0
    assert any(r["id"] == "RULE-GST-001" and r["pass"] is True for r in data["rules"])

def test_05_duplicate_collision_prevention():
    """Verify duplicate invoice submissions are rejected via collision check."""
    payload = {
        "vendor": "QA Testing Collision Ltd",
        "amount": 75000.0,
        "gstin": "27AABCU9603R1ZN",
        "po": "PO-TEST-COLLISION-1",
        "itemDesc": "Initial Clean Submission",
        "qty": 1
    }
    # First submission -> Approved
    res1 = client.post("/api/v1/invoices/manual", json=payload)
    assert res1.status_code == 200
    assert res1.json()["status"] == "Approved"

    # Exact duplicate submission -> Rejected by Gate 1 Collision Check
    res2 = client.post("/api/v1/invoices/manual", json=payload)
    assert res2.status_code == 200
    assert res2.json()["status"] == "Rejected"
    assert any(r["id"] == "RULE-DUP-001" and r["pass"] is False for r in res2.json()["rules"])

def test_06_adjudication_status_patch():
    """Verify auditor sign-off and memo notes persistence."""
    invoices = client.get("/api/v1/invoices").json()
    target_id = invoices[0]["id"]

    patch_payload = {
        "status": "Approved",
        "comments": "Audited and verified by Lead QA Controller"
    }
    response = client.patch(f"/api/v1/invoices/{target_id}/adjudicate", json=patch_payload)
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "Approved"
    assert data["notes"] == "Audited and verified by Lead QA Controller"

def test_07_ai_assistant_query():
    """Verify AP assistant queries return grounded telemetry."""
    response = client.post("/api/v1/chat/query", json={"prompt": "How many invoices are approved?"})
    assert response.status_code == 200
    data = response.json()
    assert "response" in data
    assert "Approved" in data["response"]