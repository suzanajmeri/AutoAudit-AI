import enum
from datetime import datetime, timezone
from sqlalchemy import (
    create_engine, Column, Integer, String, Numeric, DateTime, 
    ForeignKey, Text, Enum as SQLEnum
)
from sqlalchemy.orm import declarative_base, sessionmaker, relationship

def utc_now():
    """Generates timezone-aware UTC datetime."""
    return datetime.now(timezone.utc)

# ==========================================
# 1. DATABASE ENGINE & SESSION SETUP
# ==========================================
DATABASE_URL = "sqlite:///./autoaudit.db"

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


# ==========================================
# 2. STATUS & ENUM DEFINITIONS
# ==========================================
class UserRole(str, enum.Enum):
    ADMIN = "ADMIN"
    AUDITOR = "AUDITOR"


class AuditVerdict(str, enum.Enum):
    PASS = "PASS"
    REVIEW = "REVIEW"
    FAIL = "FAIL"


class FindingSeverity(str, enum.Enum):
    INFO = "INFO"
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class HumanDecision(str, enum.Enum):
    APPROVE = "APPROVE"
    HOLD = "HOLD"
    REJECT = "REJECT"


# ==========================================
# 3. AUTHENTICATION & ACCESS CONTROL TABLE
# ==========================================
class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, nullable=False, index=True)
    email = Column(String(100), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    role = Column(SQLEnum(UserRole), default=UserRole.AUDITOR, nullable=False)
    is_active = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)


# ==========================================
# 4. MASTER DATA TABLES
# ==========================================
class Vendor(Base):
    __tablename__ = "vendors"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, unique=True, index=True)
    gstin = Column(String(15), nullable=False, unique=True, index=True)
    is_active = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    invoices = relationship("InvoiceRecord", back_populates="vendor")
    pos = relationship("PurchaseOrder", back_populates="vendor")


class ProductCatalog(Base):
    __tablename__ = "product_catalog"

    id = Column(Integer, primary_key=True, index=True)
    product_code = Column(String(50), unique=True, nullable=False, index=True)
    description = Column(String(255), nullable=False)
    hsn_sac = Column(String(20), nullable=True)
    standard_unit_price = Column(Numeric(12, 4), nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    id = Column(Integer, primary_key=True, index=True)
    po_number = Column(String(100), unique=True, nullable=False, index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    vendor = relationship("Vendor", back_populates="pos")
    items = relationship("PurchaseOrderItem", back_populates="po", cascade="all, delete-orphan")
    grns = relationship("GoodsReceipt", back_populates="po")


class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"

    id = Column(Integer, primary_key=True, index=True)
    po_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False)
    item_description = Column(String(255), nullable=False)
    quantity = Column(Numeric(12, 4), nullable=False)
    unit_price = Column(Numeric(12, 4), nullable=False)

    po = relationship("PurchaseOrder", back_populates="items")


class GoodsReceipt(Base):
    __tablename__ = "goods_receipts"

    id = Column(Integer, primary_key=True, index=True)
    grn_number = Column(String(100), unique=True, nullable=False, index=True)
    po_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False)
    received_date = Column(DateTime, default=utc_now, nullable=False)

    po = relationship("PurchaseOrder", back_populates="grns")
    items = relationship("GoodsReceiptItem", back_populates="grn", cascade="all, delete-orphan")


class GoodsReceiptItem(Base):
    __tablename__ = "goods_receipt_items"

    id = Column(Integer, primary_key=True, index=True)
    grn_id = Column(Integer, ForeignKey("goods_receipts.id"), nullable=False)
    item_description = Column(String(255), nullable=False)
    received_quantity = Column(Numeric(12, 4), nullable=False)

    grn = relationship("GoodsReceipt", back_populates="items")


# ==========================================
# 5. AUDIT LEDGER & VERSIONING TABLES
# ==========================================
class InvoiceRecord(Base):
    __tablename__ = "invoices"

    id = Column(Integer, primary_key=True, index=True)
    file_hash = Column(String(64), nullable=False, index=True)
    invoice_number = Column(String(100), nullable=False, index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), nullable=True)
    raw_vendor_name = Column(String(255), nullable=True)
    gstin = Column(String(15), nullable=True)
    po_number = Column(String(100), nullable=True)
    subtotal = Column(Numeric(14, 2), nullable=False)
    tax_amount = Column(Numeric(14, 2), nullable=False)
    discount_amount = Column(Numeric(14, 2), default=0.0, nullable=False)
    grand_total = Column(Numeric(14, 2), nullable=False)
    verdict = Column(SQLEnum(AuditVerdict), default=AuditVerdict.REVIEW, nullable=False)
    version = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    vendor = relationship("Vendor", back_populates="invoices")
    findings = relationship("AuditFinding", back_populates="invoice", cascade="all, delete-orphan")
    decisions = relationship("AuditDecision", back_populates="invoice", cascade="all, delete-orphan")
    versions = relationship("AuditVersionRecord", back_populates="invoice", cascade="all, delete-orphan")


class AuditFinding(Base):
    __tablename__ = "audit_findings"

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=False)
    rule_id = Column(String(50), nullable=False)
    severity = Column(SQLEnum(FindingSeverity), nullable=False)
    message = Column(Text, nullable=False)
    expected_value = Column(String(255), nullable=True)
    observed_value = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    invoice = relationship("InvoiceRecord", back_populates="findings")


class AuditDecision(Base):
    __tablename__ = "audit_decisions"

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=False)
    auditor_name = Column(String(100), nullable=False)
    decision = Column(SQLEnum(HumanDecision), nullable=False)
    comment = Column(Text, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    invoice = relationship("InvoiceRecord", back_populates="decisions")


class AuditVersionRecord(Base):
    __tablename__ = "audit_versions"

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=False)
    version = Column(Integer, nullable=False)
    action = Column(String(100), nullable=False)
    actor = Column(String(100), nullable=False)
    snapshot_verdict = Column(String(20), nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    invoice = relationship("InvoiceRecord", back_populates="versions")


# ==========================================
# 6. LIFECYCLE & DEPENDENCY INJECTION
# ==========================================
def init_db():
    Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()