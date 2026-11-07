from app.database import (
    init_db, SessionLocal, Vendor, PurchaseOrder, 
    PurchaseOrderItem, GoodsReceipt, GoodsReceiptItem, User, UserRole
)
from app.auth import SecurityService

def seed():
    init_db()
    db = SessionLocal()
    try:
        # 1. Seed Default Admin User
        admin_user = db.query(User).filter(User.username == "admin").first()
        if not admin_user:
            admin_user = User(
                username="admin",
                email="admin@autoaudit.ai",
                hashed_password=SecurityService.hash_password("Admin@123"),
                role=UserRole.ADMIN,
                is_active=1
            )
            db.add(admin_user)
            print(" Created Admin user: admin / Admin@123")

        # 2. Seed Default Auditor User
        auditor_user = db.query(User).filter(User.username == "auditor").first()
        if not auditor_user:
            auditor_user = User(
                username="auditor",
                email="auditor@autoaudit.ai",
                hashed_password=SecurityService.hash_password("Auditor@123"),
                role=UserRole.AUDITOR,
                is_active=1
            )
            db.add(auditor_user)
            print(" Created Auditor user: auditor / Auditor@123")

        # 3. Seed Master Vendor
        vendor = db.query(Vendor).filter(Vendor.name == "TechSolutions Ltd.").first()
        if not vendor:
            vendor = Vendor(name="TechSolutions Ltd.", gstin="27AABCU9603R1ZN")
            db.add(vendor)
            db.flush()
            print(" Created Master Vendor: TechSolutions Ltd.")

        # 4. Seed Authorized Purchase Order
        po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == "PO-2026-001").first()
        if not po:
            po = PurchaseOrder(po_number="PO-2026-001", vendor_id=vendor.id)
            db.add(po)
            db.flush()

            db.add(PurchaseOrderItem(
                po_id=po.id,
                item_description="Cloud Server Hosting",
                quantity=10.0,
                unit_price=1000.0
            ))
            print(" Created Purchase Order: PO-2026-001")

        # 5. Seed Warehouse Goods Receipt (GRN)
        grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == "GRN-2026-001").first()
        if not grn:
            grn = GoodsReceipt(grn_number="GRN-2026-001", po_id=po.id)
            db.add(grn)
            db.flush()

            db.add(GoodsReceiptItem(
                grn_id=grn.id,
                item_description="Cloud Server Hosting",
                received_quantity=10.0
            ))
            print(" Created Goods Receipt: GRN-2026-001")

        db.commit()
        print("\nDatabase pre-seeding complete! Default users and master records are ready.")
    except Exception as e:
        db.rollback()
        print(f"Error during seeding: {e}")
    finally:
        db.close()

if __name__ == "__main__":
    seed()