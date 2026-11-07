import sys
import time
import requests

BASE_URL = "http://127.0.0.1:8000/api/v1"

def print_result(step_name, success, detail=""):
    badge = "[PASS]" if success else "[FAIL]"
    print(f"{badge} {step_name}")
    if detail:
        print(f"       -> {detail}")
    if not success:
        sys.exit(1)

def run_e2e_tests():
    print("\n========================================================")
    print("      AutoAudit-AI Automated End-to-End Test Suite      ")
    print("========================================================\n")

    # 1. Connection & Initial Ledger State
    try:
        res = requests.get(f"{BASE_URL}/invoices", timeout=5)
        print_result("1. API Connectivity & Database Read", res.status_code == 200, f"HTTP {res.status_code}")
        initial_data = res.json()
        initial_count = len(initial_data)
        print_result("   Initial Records Present", initial_count > 0, f"Found {initial_count} seeded invoices")
    except Exception as e:
        print_result("1. API Connectivity", False, f"Could not connect to {BASE_URL}. Ensure uvicorn is running: {e}")
        return

    # 2. Modulus-36 Valid GSTIN & Tax Arithmetic Invariant
    valid_payload = {
        "vendor": "Test Valid Corp",
        "amount": 118000.0,
        "gstin": "27AABCU9603R1ZN",  # Known valid Modulus-36 GSTIN
        "po": "PO-TEST-001",
        "itemDesc": "Cloud Storage Compute Cluster",
        "qty": 1
    }
    res = requests.post(f"{BASE_URL}/invoices/manual", json=valid_payload)
    print_result("2. Manual Invoice Creation (Valid GSTIN)", res.status_code == 200)
    created_inv = res.json()
    
    # Assert Modulus-36 rule passed
    gst_rule = next((r for r in created_inv["rules"] if r["id"] == "RULE-GST-001"), None)
    gst_passed = gst_rule and (gst_rule.get("pass") or gst_rule.get("pass_"))
    print_result("   Modulus-36 Validation Passed", gst_passed, gst_rule.get("desc", ""))

    # Assert Tax Math (Base 1,00,000 + Tax 18,000 = 1,18,000)
    item = created_inv["items"][0]
    expected_base = round(118000.0 / 1.18, 2)
    expected_tax = round(118000.0 - expected_base, 2)
    math_correct = abs(item["rate"] - expected_base) < 0.05 and abs(item["tax"] - expected_tax) < 0.05
    print_result("   18% GST Mathematical Equilibrium", math_correct, f"Base: ₹{item['rate']} | Tax: ₹{item['tax']}")

    # 3. Modulus-36 Invalid GSTIN Checksum Detection
    invalid_gst_payload = {
        "vendor": "Corrupted GST Entity",
        "amount": 50000.0,
        "gstin": "27AABCU9603R1ZZ",  # Invalid check digit
        "po": "PO-TEST-002",
        "itemDesc": "Hardware components",
        "qty": 5
    }
    res = requests.post(f"{BASE_URL}/invoices/manual", json=invalid_gst_payload)
    corrupt_inv = res.json()
    corrupt_rule = next((r for r in corrupt_inv["rules"] if r["id"] == "RULE-GST-001"), None)
    corrupt_failed = corrupt_rule and not (corrupt_rule.get("pass") or corrupt_rule.get("pass_"))
    print_result("3. Invalid GSTIN Detection (RULE-GST-001)", corrupt_failed and corrupt_inv["status"] == "Pending", 
                 f"Status flagged as: {corrupt_inv['status']}")

    # 4. Duplicate Collision Invariant (Same Vendor & Amount)
    dupe_res = requests.post(f"{BASE_URL}/invoices/manual", json=valid_payload)
    dupe_inv = dupe_res.json()
    dupe_rule = next((r for r in dupe_inv["rules"] if r["id"] == "RULE-DUP-001"), None)
    dupe_caught = dupe_rule and not (dupe_rule.get("pass") or dupe_rule.get("pass_"))
    print_result("4. Duplicate Collision Detection (RULE-DUP-001)", dupe_caught and dupe_inv["status"] == "Rejected", 
                 f"Flagged duplicate status: {dupe_inv['status']}")

    # 5. Adjudication Status Update
    adj_id = created_inv["id"]
    adj_payload = {"status": "Approved", "comments": "Automated verification pass."}
    adj_res = requests.patch(f"{BASE_URL}/invoices/{adj_id}/adjudicate", json=adj_payload)
    print_result("5. Adjudication Workflow Endpoint", adj_res.status_code == 200, f"Updated {adj_id} to Approved")

    # 6. AI Assistant Grounded Query
    chat_res = requests.post(f"{BASE_URL}/chat/query", json={"prompt": "Check for duplicate invoices"})
    chat_output = chat_res.json().get("response", "")
    has_dupe_reference = "duplicate" in chat_output.lower() or "collision" in chat_output.lower()
    print_result("6. AI Assistant Query Grounding", chat_res.status_code == 200 and has_dupe_reference,
                 "Assistant correctly identified live collision records")

    print("\n--------------------------------------------------------")
    print("   ALL AUTOMATED CHECKS PASSED: 100% System Integrity   ")
    print("--------------------------------------------------------\n")

if __name__ == "__main__":
    run_e2e_tests()