from decimal import Decimal
from datetime import datetime
from typing import List, Optional, Dict
from pydantic import BaseModel, Field, ConfigDict
from app.database import AuditVerdict, FindingSeverity, HumanDecision, UserRole

# ==========================================
# 1. AUTHENTICATION SCHEMAS
# ==========================================
class UserLoginRequest(BaseModel):
    username: str = Field(..., min_length=1)
    password: str = Field(..., min_length=1)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: UserRole
    username: str


class UserProfileResponse(BaseModel):
    id: int
    username: str
    email: str
    role: UserRole
    created_at: datetime


# ==========================================
# 2. INVOICE INPUT SCHEMAS
# ==========================================
class LineItemInput(BaseModel):
    description: str = Field(..., min_length=1)
    quantity: Decimal = Field(..., gt=0)
    unit_price: Decimal = Field(..., ge=0)
    declared_total: Decimal = Field(..., ge=0)


class InvoiceAuditRequest(BaseModel):
    invoice_number: str = Field(..., min_length=1)
    vendor_name: str = Field(..., min_length=1)
    gstin: Optional[str] = None
    po_number: Optional[str] = None
    line_items: List[LineItemInput] = Field(..., min_length=1)
    tax_rate_percent: Decimal = Field(default=Decimal("18.0"), ge=0, le=100)
    declared_subtotal: Decimal = Field(..., ge=0)
    declared_tax: Decimal = Field(..., ge=0)
    declared_discount: Decimal = Field(default=Decimal("0.0"), ge=0)
    declared_grand_total: Decimal = Field(..., ge=0)
    file_bytes_mock: Optional[str] = None


# ==========================================
# 3. AUDIT FINDINGS & RESPONSE SCHEMAS
# ==========================================
class FindingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rule_id: str
    severity: FindingSeverity
    message: str
    expected_value: Optional[str] = None
    observed_value: Optional[str] = None


class AuditResultResponse(BaseModel):
    invoice_id: int
    invoice_number: str
    verdict: AuditVerdict
    file_hash: str
    findings_count: int
    findings: List[FindingResponse]


class InvoiceDetailResponse(BaseModel):
    id: int
    invoice_number: str
    vendor_name: Optional[str]
    gstin: Optional[str]
    po_number: Optional[str]
    subtotal: float
    tax_amount: float
    discount_amount: float
    grand_total: float
    verdict: AuditVerdict
    file_hash: str
    version: int
    created_at: datetime
    findings: List[FindingResponse]


# ==========================================
# 4. HUMAN REVIEW & VERSION SCHEMAS
# ==========================================
class HumanReviewRequest(BaseModel):
    auditor_name: str = Field(..., min_length=2)
    decision: HumanDecision
    comment: str = Field(..., min_length=3)


class HumanReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_id: int
    auditor_name: str
    decision: HumanDecision
    comment: str
    created_at: datetime


class VersionRecordResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_id: int
    version: int
    action: str
    actor: str
    snapshot_verdict: str
    notes: Optional[str]
    created_at: datetime


# ==========================================
# 5. DASHBOARD STATISTICS SCHEMA
# ==========================================
class DashboardStatsResponse(BaseModel):
    total_invoices: int
    approved_count: int
    approved_percent: float
    review_count: int
    review_percent: float
    rejected_count: int
    rejected_percent: float
    top_exceptions: Dict[str, int]


# ==========================================
# 6. MASTER DATA SCHEMAS
# ==========================================
class VendorCreate(BaseModel):
    name: str = Field(..., min_length=1)
    gstin: str = Field(..., min_length=15, max_length=15)


class ProductCatalogCreate(BaseModel):
    product_code: str = Field(..., min_length=1)
    description: str = Field(..., min_length=1)
    hsn_sac: Optional[str] = None
    standard_unit_price: Decimal = Field(..., ge=0)


class PurchaseOrderItemCreate(BaseModel):
    item_description: str
    quantity: Decimal
    unit_price: Decimal


class PurchaseOrderCreate(BaseModel):
    po_number: str
    vendor_id: int
    items: List[PurchaseOrderItemCreate]


class GoodsReceiptItemCreate(BaseModel):
    item_description: str
    received_quantity: Decimal


class GoodsReceiptCreate(BaseModel):
    grn_number: str
    po_id: int
    items: List[GoodsReceiptItemCreate]