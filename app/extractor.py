import pymupdf  # Modern PyMuPDF import (removes fitz deprecation warning)
import re
from decimal import Decimal
from typing import Optional, List, Dict, Any


# ==========================================
# 1. HELPER: CLEAN & CONVERT MONEY STRINGS
# ==========================================
def clean_amount(val_str: str) -> Optional[Decimal]:
    """Cleans currency symbols and commas (e.g. '₹ 1,25,000.00' -> Decimal('125000.00'))."""
    if not val_str:
        return None
    try:
        cleaned = re.sub(r"[₹$,\s]", "", val_str.strip())
        return Decimal(cleaned)
    except Exception:
        return None


# ==========================================
# 2. PDF EXTRACTION SERVICE
# ==========================================
class PDFInvoiceExtractor:
    @staticmethod
    def extract_text_from_pdf(file_bytes: bytes) -> str:
        """Opens a PDF from memory and extracts all text content across pages."""
        doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        full_text = []
        for page in doc:
            full_text.append(page.get_text())
        doc.close()
        return "\n".join(full_text)

    @classmethod
    def parse_invoice_fields(cls, file_bytes: bytes) -> Dict[str, Any]:
        """
        Parses raw PDF text into structured fields required by the Audit Engine.
        Uses regex patterns to locate invoice numbers, GSTINs, PO numbers, and amounts.
        """
        text = cls.extract_text_from_pdf(file_bytes)

        # -------------------------------------------------------------
        # A. EXTRACT METADATA (Invoice #, PO #, GSTIN, Vendor)
        # -------------------------------------------------------------
        inv_match = re.search(r"(?i)(?:invoice\s*(?:no|number|#)?[:\s]+)([A-Z0-9\-_/]+)", text)
        invoice_number = inv_match.group(1).strip() if inv_match else "INV-UNKNOWN"

        gstin_match = re.search(r"\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b", text)
        gstin = gstin_match.group(1).strip() if gstin_match else None

        po_match = re.search(r"(?i)(?:po\s*(?:no|number|#)?|purchase\s*order[:\s]+)([A-Z0-9\-_/]+)", text)
        po_number = po_match.group(1).strip() if po_match else None

        vendor_match = re.search(r"(?i)(?:vendor|seller|supplier|from)[:\s]+([A-Za-z0-9\s.,&]+)", text)
        vendor_name = vendor_match.group(1).split("\n")[0].strip() if vendor_match else "Unknown Vendor"

        # -------------------------------------------------------------
        # B. EXTRACT FINANCIAL TOTALS
        # -------------------------------------------------------------
        subtotal_match = re.search(r"(?i)(?:subtotal|sub\s*total|taxable\s*value)[:\s]+([₹\d,.]+)", text)
        subtotal = clean_amount(subtotal_match.group(1)) if subtotal_match else Decimal("0.00")

        tax_match = re.search(r"(?i)(?:tax\s*amount|gst\s*amount|total\s*tax)[:\s]+([₹\d,.]+)", text)
        tax = clean_amount(tax_match.group(1)) if tax_match else Decimal("0.00")

        discount_match = re.search(r"(?i)(?:discount)[:\s]+([₹\d,.]+)", text)
        discount = clean_amount(discount_match.group(1)) if discount_match else Decimal("0.00")

        grand_match = re.search(r"(?i)(?:grand\s*total|total\s*amount|invoice\s*total)[:\s]+([₹\d,.]+)", text)
        grand_total = clean_amount(grand_match.group(1)) if grand_match else Decimal("0.00")

        # -------------------------------------------------------------
        # C. EXTRACT LINE ITEMS
        # -------------------------------------------------------------
        line_items = []
        for line in text.split("\n"):
            match = re.search(r"^([A-Za-z\s]+)\s+(\d+(?:\.\d+)?)\s+([\d,.]+)\s+([\d,.]+)$", line.strip())
            if match:
                desc = match.group(1).strip()
                qty = clean_amount(match.group(2))
                rate = clean_amount(match.group(3))
                total = clean_amount(match.group(4))
                if desc and qty and rate and total:
                    line_items.append({
                        "description": desc,
                        "quantity": str(qty),
                        "unit_price": str(rate),
                        "declared_total": str(total)
                    })

        if not line_items:
            line_items.append({
                "description": "General Invoiced Services",
                "quantity": "1.00",
                "unit_price": str(subtotal),
                "declared_total": str(subtotal)
            })

        return {
            "invoice_number": invoice_number,
            "vendor_name": vendor_name,
            "gstin": gstin,
            "po_number": po_number,
            "line_items": line_items,
            "tax_rate_percent": "18.0",
            "declared_subtotal": str(subtotal),
            "declared_tax": str(tax),
            "declared_discount": str(discount),
            "declared_grand_total": str(grand_total)
        }