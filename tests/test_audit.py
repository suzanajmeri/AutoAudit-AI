import pytest
from decimal import Decimal
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.engine import validate_gstin_checksum

# ==========================================
# 1. ISOLATED TEST DATABASE SETUP (StaticPool)[cite: 4]
# ==========================================
SQLALCHEMY_DATABASE_URL = "sqlite:///:memory:"
engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base.metadata.create_all(bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db
client = TestClient(app)


# ==========================================
# 2. GSTIN CHECKSUM TEST[cite: 2, 4]
# ==========================================
def test_gstin_checksum():
    """Verifies valid and invalid Indian GSTIN check digits via Modulus-36[cite: 2, 4]."""
    valid_gstin = "27AABCU9603R1ZN"
    invalid_gstin = "27AABCU9603R1ZM"
    assert validate_gstin_checksum(valid_gstin) is True
    assert validate_gstin_checksum(invalid_gstin) is False


# ==========================================
# 3. DETERMINISTIC ARITHMETIC TESTS[cite: 2, 4]
# ==========================================
def test_arithmetic_invariant_pass():
    """Verifies that an invoice with exact arithmetic achieves PASS[cite: 2, 4]."""
    client.post("/api/v1/vendors", json={"name": "TechCorp Solutions", "gstin": "27AABCU9603R1ZN"})

    payload = {
        "invoice_number": "INV-PASS-001",
        "vendor_name": "TechCorp Solutions",
        "gstin": "27AABCU9603R1ZN",
        "po_number": None,
        "line_items": [
            {"description": "IT Support", "quantity": "10.00", "unit_price": "500.00", "declared_total": "5000.00"},
            {"description": "Hardware Installation", "quantity": "2.00", "unit_price": "1500.00", "declared_total": "3000.00"}
        ],
        "tax_rate_percent": "18.0",
        "declared_subtotal": "8000.00",
        "declared_tax": "1440.00",
        "declared_discount": "0.00",
        "declared_grand_total": "9440.00",
        "file_bytes_mock": "payload_file_v1"
    }
    response = client.post("/api/v1/audit/manual", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["verdict"] == "PASS"
    assert data["findings_count"] == 1


def test_line_total_mismatch():
    """Flags CRITICAL arithmetic errors when line item totals are manipulated[cite: 2, 4]."""
    payload = {
        "invoice_number": "INV-FAIL-002",
        "vendor_name": "TechCorp Solutions",
        "gstin": "27AABCU9603R1ZN",
        "po_number": None,
        "line_items": [
            {"description": "Server Maintenance", "quantity": "10.00", "unit_price": "500.00", "declared_total": "5500.00"}
        ],
        "tax_rate_percent": "18.0",
        "declared_subtotal": "5500.00",
        "declared_tax": "990.00",
        "declared_discount": "0.00",
        "declared_grand_total": "6490.00",
        "file_bytes_mock": "payload_file_v2"
    }
    response = client.post("/api/v1/audit/manual", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["verdict"] == "FAIL"
    rule_ids = [f["rule_id"] for f in data["findings"]]
    assert "RULE-MATH-001" in rule_ids


# ==========================================
# 4. DUPLICATE FINGERPRINT DETECTION TEST[cite: 2, 4]
# ==========================================
def test_duplicate_file_detection():
    """Detects and flags re-uploading an identical file payload using SHA-256[cite: 2, 4]."""
    payload = {
        "invoice_number": "INV-DUP-100",
        "vendor_name": "TechCorp Solutions",
        "gstin": "27AABCU9603R1ZN",
        "po_number": None,
        "line_items": [
            {"description": "Cloud Hosting", "quantity": "1.00", "unit_price": "1000.00", "declared_total": "1000.00"}
        ],
        "tax_rate_percent": "18.0",
        "declared_subtotal": "1000.00",
        "declared_tax": "180.00",
        "declared_discount": "0.00",
        "declared_grand_total": "1180.00",
        "file_bytes_mock": "identical_raw_stream_test"
    }
    res1 = client.post("/api/v1/audit/manual", json=payload)
    assert res1.status_code == 200

    payload["invoice_number"] = "INV-DUP-101"
    res2 = client.post("/api/v1/audit/manual", json=payload)
    assert res2.status_code == 200
    data = res2.json()
    assert data["verdict"] == "FAIL"
    rule_ids = [f["rule_id"] for f in data["findings"]]
    assert "RULE-DUP-001" in rule_ids


# ==========================================
# 5. THREE-WAY RECONCILIATION TEST[cite: 1, 2, 4]
# ==========================================
def test_three_way_match_price_and_quantity_breach():
    """Validates Three-Way matching against price creep and over-billing[cite: 1, 2, 4]."""
    unique_gstin = "29AABCU9603R1ZL"
    v_res = client.post("/api/v1/vendors", json={"name": "Logistics Hub", "gstin": unique_gstin})
    assert v_res.status_code == 201
    v_id = v_res.json()["id"]

    client.post("/api/v1/purchase-orders", json={
        "po_number": "PO-9901",
        "vendor_id": v_id,
        "items": [{"item_description": "Steel Rods", "quantity": "100.00", "unit_price": "200.00"}]
    })

    client.post("/api/v1/goods-receipts", json={
        "grn_number": "GRN-4401",
        "po_id": 1,
        "items": [{"item_description": "Steel Rods", "received_quantity": "80.00"}]
    })

    invoice_payload = {
        "invoice_number": "INV-OVERBILL-01",
        "vendor_name": "Logistics Hub",
        "gstin": unique_gstin,
        "po_number": "PO-9901",
        "line_items": [
            {"description": "Steel Rods", "quantity": "100.00", "unit_price": "250.00", "declared_total": "25000.00"}
        ],
        "tax_rate_percent": "18.0",
        "declared_subtotal": "25000.00",
        "declared_tax": "4500.00",
        "declared_discount": "0.00",
        "declared_grand_total": "29500.00",
        "file_bytes_mock": "stream_match_breach"
    }

    res = client.post("/api/v1/audit/manual", json=invoice_payload)
    assert res.status_code == 200
    data = res.json()
    assert data["verdict"] == "FAIL"
    rule_ids = [f["rule_id"] for f in data["findings"]]
    assert "RULE-MATCH-003" in rule_ids
    assert "RULE-MATCH-004" in rule_ids


# ==========================================
# 6. ML ANOMALY DETECTION TEST[cite: 2, 4]
# ==========================================
def test_ml_anomaly_detection_trigger():
    """Seeds historical invoices to establish baseline and verifies outlier detection[cite: 2, 4]."""
    vendor = "CloudFleet Services"
    unique_gstin = "24AAACB4066J1ZU"  # Mathematically verified valid Gujarat GSTIN
    v_res = client.post("/api/v1/vendors", json={"name": vendor, "gstin": unique_gstin})
    assert v_res.status_code == 201

    # Seed 6 baseline normal invoices around INR 1,000[cite: 2]
    amounts = ["1000.00", "1050.00", "980.00", "1020.00", "1010.00", "990.00"]
    for i, base_amt in enumerate(amounts, start=1):
        subtotal = Decimal(base_amt)
        tax = subtotal * Decimal("0.18")
        total = subtotal + tax
        res = client.post("/api/v1/audit/manual", json={
            "invoice_number": f"INV-SEED-{i}",
            "vendor_name": vendor,
            "gstin": unique_gstin,
            "po_number": None,
            "line_items": [{"description": "Standard Unit", "quantity": "1.00", "unit_price": str(subtotal), "declared_total": str(subtotal)}],
            "tax_rate_percent": "18.0",
            "declared_subtotal": str(subtotal),
            "declared_tax": str(tax),
            "declared_discount": "0.00",
            "declared_grand_total": str(total),
            "file_bytes_mock": f"seed_hash_{i}"
        })
        assert res.status_code == 200

    # Submit an anomalous spike invoice (INR 50,000 vs ~1,180 baseline average)[cite: 2]
    spike_payload = {
        "invoice_number": "INV-SPIKE-999",
        "vendor_name": vendor,
        "gstin": unique_gstin,
        "po_number": None,
        "line_items": [{"description": "Special Server", "quantity": "1.00", "unit_price": "50000.00", "declared_total": "50000.00"}],
        "tax_rate_percent": "18.0",
        "declared_subtotal": "50000.00",
        "declared_tax": "9000.00",
        "declared_discount": "0.00",
        "declared_grand_total": "59000.00",
        "file_bytes_mock": "spike_hash_test"
    }

    res = client.post("/api/v1/audit/manual", json=spike_payload)
    assert res.status_code == 200
    data = res.json()
    rule_ids = [f["rule_id"] for f in data["findings"]]
    assert "RULE-RISK-001" in rule_ids
    assert data["verdict"] in ["REVIEW", "FAIL"]