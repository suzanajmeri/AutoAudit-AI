import hashlib
import re
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Tuple
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.database import (
    InvoiceRecord, AuditFinding, AuditVerdict, FindingSeverity,
    Vendor, PurchaseOrder, PurchaseOrderItem, GoodsReceipt, GoodsReceiptItem
)
from app.schemas import InvoiceAuditRequest
from app.anomaly import AnomalyDetector

# Fixed monetary precision constant (2 decimal places)[cite: 2, 4]
TWO_PLACES = Decimal("0.01")


# ==========================================
# 1. HELPER FUNCTIONS (Rounding, Hash & Checksum)
# ==========================================
def round_currency(val: Decimal) -> Decimal:
    """Rounds values deterministically using ROUND_HALF_UP to match standard accounting rules[cite: 2, 4]."""
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def calculate_sha256(content: bytes) -> str:
    """Produces a unique 64-character SHA-256 fingerprint of the file bytes[cite: 2, 4]."""
    return hashlib.sha256(content).hexdigest()


def validate_gstin_checksum(gstin: str) -> bool:
    """Validates a 15-character Indian GSTIN using the official Modulus-36 algorithm[cite: 2, 4]."""
    # Verify standard pattern: 2 State digits + 10 PAN alphanumeric + 1 Entity + 'Z' + 1 Check Digit[cite: 2, 4]
    if not re.match(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$", gstin):
        return False

    chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    char_map = {c: i for i, c in enumerate(chars)}

    factor = 1
    total = 0
    # Process the first 14 characters to calculate the expected 15th check digit
    for i in range(14):
        code_point = char_map[gstin[i]]
        digit = code_point * factor
        factor = 1 if factor == 2 else 2  # Alternates multiplier between 1 and 2
        digit = (digit // 36) + (digit % 36)
        total += digit

    remainder = total % 36
    check_code = (36 - remainder) % 36
    expected_char = chars[check_code]
    return gstin[14] == expected_char


# ==========================================
# 2. DETERMINISTIC & AI AUDIT ENGINE
# ==========================================
class AuditEngine:
    @staticmethod
    def audit_invoice(
        db: Session,
        request: InvoiceAuditRequest,
        raw_file_bytes: bytes
    ) -> Tuple[AuditVerdict, List[AuditFinding], str]:
        findings: List[AuditFinding] = []
        file_hash = calculate_sha256(raw_file_bytes)

        # -------------------------------------------------------------
        # CHECK 1: DUPLICATE DETECTION (SHA-256 & Business Key)
        # -------------------------------------------------------------
        # Exact duplicate detection via file SHA-256 hash[cite: 2, 4]
        existing_hash = db.query(InvoiceRecord).filter(InvoiceRecord.file_hash == file_hash).first()
        if existing_hash:
            findings.append(AuditFinding(
                rule_id="RULE-DUP-001",
                severity=FindingSeverity.CRITICAL,
                message="Exact duplicate document detected via SHA-256 fingerprint[cite: 2, 4].",
                expected_value="Unique File Hash",
                observed_value=file_hash
            ))

        # Potential business duplicate check (same invoice number + vendor)[cite: 2, 4]
        existing_invoice_num = db.query(InvoiceRecord).filter(
            InvoiceRecord.invoice_number == request.invoice_number,
            InvoiceRecord.raw_vendor_name == request.vendor_name
        ).first()
        if existing_invoice_num:
            findings.append(AuditFinding(
                rule_id="RULE-DUP-002",
                severity=FindingSeverity.CRITICAL,
                message=f"Invoice number '{request.invoice_number}' is already registered for vendor '{request.vendor_name}'[cite: 2, 4].",
                expected_value="Unique Vendor Invoice Number",
                observed_value=request.invoice_number
            ))

        # -------------------------------------------------------------
        # CHECK 2: FINANCIAL ARITHMETIC RECONCILIATION
        # -------------------------------------------------------------
        calculated_subtotal = Decimal("0.00")

        # Line item math verification: Quantity * Unit Price == Line Total[cite: 2, 4]
        for idx, item in enumerate(request.line_items, start=1):
            expected_line_total = round_currency(item.quantity * item.unit_price)
            declared_line_total = round_currency(item.declared_total)
            calculated_subtotal += expected_line_total

            if expected_line_total != declared_line_total:
                findings.append(AuditFinding(
                    rule_id="RULE-MATH-001",
                    severity=FindingSeverity.CRITICAL,
                    message=f"Line item #{idx} ({item.description}) total arithmetic mismatch[cite: 2, 4].",
                    expected_value=str(expected_line_total),
                    observed_value=str(declared_line_total)
                ))

        # Subtotal match: Sum of lines == Declared Subtotal[cite: 2, 4]
        calculated_subtotal = round_currency(calculated_subtotal)
        declared_subtotal = round_currency(request.declared_subtotal)
        if calculated_subtotal != declared_subtotal:
            findings.append(AuditFinding(
                rule_id="RULE-MATH-002",
                severity=FindingSeverity.CRITICAL,
                message="Sum of line items does not equal declared subtotal[cite: 2, 4].",
                expected_value=str(calculated_subtotal),
                observed_value=str(declared_subtotal)
            ))

        # Tax calculation check: Subtotal * Tax Rate % == Declared Tax[cite: 2, 4]
        expected_tax = round_currency(declared_subtotal * (request.tax_rate_percent / Decimal("100.0")))
        declared_tax = round_currency(request.declared_tax)
        if expected_tax != declared_tax:
            findings.append(AuditFinding(
                rule_id="RULE-MATH-003",
                severity=FindingSeverity.HIGH,
                message=f"Tax calculation mismatch at {request.tax_rate_percent}%[cite: 2, 4].",
                expected_value=str(expected_tax),
                observed_value=str(declared_tax)
            ))

        # Grand total check: Subtotal + Tax - Discount == Grand Total[cite: 2, 4]
        expected_grand_total = round_currency(declared_subtotal + declared_tax - round_currency(request.declared_discount))
        declared_grand_total = round_currency(request.declared_grand_total)
        if expected_grand_total != declared_grand_total:
            findings.append(AuditFinding(
                rule_id="RULE-MATH-004",
                severity=FindingSeverity.CRITICAL,
                message="Grand total formula balance check failed (Subtotal + Tax - Discount != Grand Total)[cite: 2, 4].",
                expected_value=str(expected_grand_total),
                observed_value=str(declared_grand_total)
            ))

        # -------------------------------------------------------------
        # CHECK 3: GST & VENDOR COMPLIANCE
        # -------------------------------------------------------------
        vendor_match = db.query(Vendor).filter(
            func.lower(Vendor.name) == request.vendor_name.strip().lower()
        ).first()

        # Check vendor presence in approved master directory[cite: 2, 4]
        if not vendor_match:
            findings.append(AuditFinding(
                rule_id="RULE-VEN-001",
                severity=FindingSeverity.HIGH,
                message=f"Vendor '{request.vendor_name}' is not registered in the approved vendor master directory[cite: 2, 4].",
                expected_value="Registered Master Vendor",
                observed_value=request.vendor_name
            ))
        elif not vendor_match.is_active:
            findings.append(AuditFinding(
                rule_id="RULE-VEN-002",
                severity=FindingSeverity.CRITICAL,
                message=f"Vendor '{request.vendor_name}' is currently flagged as INACTIVE/SUSPENDED[cite: 2, 4].",
                expected_value="Active Vendor Status",
                observed_value="Inactive"
            ))

        # GSTIN Validation[cite: 2, 4]
        if request.gstin:
            if not validate_gstin_checksum(request.gstin):
                findings.append(AuditFinding(
                    rule_id="RULE-GST-001",
                    severity=FindingSeverity.CRITICAL,
                    message="GSTIN format or Modulus-36 checksum validation failed[cite: 2, 4].",
                    expected_value="Valid 15-digit Checksummed GSTIN",
                    observed_value=request.gstin
                ))
            elif vendor_match and vendor_match.gstin != request.gstin:
                findings.append(AuditFinding(
                    rule_id="RULE-GST-002",
                    severity=FindingSeverity.CRITICAL,
                    message="GSTIN on invoice does not match the GSTIN stored in vendor master[cite: 2, 4].",
                    expected_value=vendor_match.gstin,
                    observed_value=request.gstin
                ))
        else:
            findings.append(AuditFinding(
                rule_id="RULE-GST-003",
                severity=FindingSeverity.MEDIUM,
                message="Invoice does not declare a GSTIN number[cite: 2, 4].",
                expected_value="Present GSTIN",
                observed_value="None"
            ))

        # -------------------------------------------------------------
        # CHECK 4: THREE-WAY MATCHING (PO & GRN)
        # -------------------------------------------------------------
        if request.po_number:
            po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == request.po_number).first()
            if not po:
                findings.append(AuditFinding(
                    rule_id="RULE-MATCH-001",
                    severity=FindingSeverity.HIGH,
                    message=f"Declared Purchase Order #{request.po_number} does not exist[cite: 2, 4].",
                    expected_value="Valid PO Number",
                    observed_value=request.po_number
                ))
            else:
                for line in request.line_items:
                    # Match item by description on PO[cite: 2, 4]
                    po_item = db.query(PurchaseOrderItem).filter(
                        PurchaseOrderItem.po_id == po.id,
                        func.lower(PurchaseOrderItem.item_description) == line.description.strip().lower()
                    ).first()

                    if not po_item:
                        findings.append(AuditFinding(
                            rule_id="RULE-MATCH-002",
                            severity=FindingSeverity.HIGH,
                            message=f"Item '{line.description}' was not authorized on PO #{request.po_number}[cite: 2, 4].",
                            expected_value="Item present on PO",
                            observed_value=line.description
                        ))
                    else:
                        # Price variance: unit price cannot exceed authorized PO rate[cite: 2, 4]
                        if round_currency(line.unit_price) > round_currency(po_item.unit_price):
                            findings.append(AuditFinding(
                                rule_id="RULE-MATCH-003",
                                severity=FindingSeverity.CRITICAL,
                                message=f"Unit price creep detected for '{line.description}'. Invoiced rate exceeds PO rate[cite: 2, 4].",
                                expected_value=str(round_currency(po_item.unit_price)),
                                observed_value=str(round_currency(line.unit_price))
                            ))

                        # GRN matching: Billed Quantity <= Warehouse Received Quantity
                        grn_qty_sum = db.query(func.coalesce(func.sum(GoodsReceiptItem.received_quantity), 0)).join(
                            GoodsReceipt, GoodsReceipt.id == GoodsReceiptItem.grn_id
                        ).filter(
                            GoodsReceipt.po_id == po.id,
                            func.lower(GoodsReceiptItem.item_description) == line.description.strip().lower()
                        ).scalar()

                        if line.quantity > Decimal(str(grn_qty_sum)):
                            findings.append(AuditFinding(
                                rule_id="RULE-MATCH-004",
                                severity=FindingSeverity.CRITICAL,
                                message=f"Over-billing quantity violation for '{line.description}'. Billed qty exceeds received warehouse GRN qty[cite: 2, 4].",
                                expected_value=f"<= {grn_qty_sum}",
                                observed_value=str(line.quantity)
                            ))
        else:
            findings.append(AuditFinding(
                rule_id="RULE-MATCH-005",
                severity=FindingSeverity.LOW,
                message="No Purchase Order reference supplied. Three-way reconciliation bypassed[cite: 2, 4].",
                expected_value="PO Reference",
                observed_value="None"
            ))

        # -------------------------------------------------------------
        # CHECK 5: AI/ML ANOMALY DETECTION (Isolation Forest)
        # -------------------------------------------------------------
        # Statistical outlier evaluation against vendor invoice history[cite: 1, 2, 4]
        anomaly_finding = AnomalyDetector.evaluate_vendor_invoice_anomaly(
            db=db,
            vendor_name=request.vendor_name,
            current_amount=request.declared_grand_total
        )
        if anomaly_finding:
            findings.append(anomaly_finding)

        # -------------------------------------------------------------
        # CHECK 6: VERDICT GENERATION POLICY
        # -------------------------------------------------------------
        # Any CRITICAL failure -> FAIL. Any HIGH or MEDIUM warning -> REVIEW. Otherwise -> PASS[cite: 1, 2, 4].
        has_critical = any(f.severity == FindingSeverity.CRITICAL for f in findings)
        has_high_or_med = any(f.severity in (FindingSeverity.HIGH, FindingSeverity.MEDIUM) for f in findings)

        if has_critical:
            verdict = AuditVerdict.FAIL
        elif has_high_or_med:
            verdict = AuditVerdict.REVIEW
        else:
            verdict = AuditVerdict.PASS

        return verdict, findings, file_hash