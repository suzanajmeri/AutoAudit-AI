import numpy as np
from decimal import Decimal
from typing import Optional
from sqlalchemy.orm import Session
from sklearn.ensemble import IsolationForest

from app.database import InvoiceRecord, AuditFinding, FindingSeverity


# ==========================================
# ML ANOMALY DETECTION ENGINE
# ==========================================
class AnomalyDetector:
    @staticmethod
    def evaluate_vendor_invoice_anomaly(
        db: Session,
        vendor_name: str,
        current_amount: Decimal
    ) -> Optional[AuditFinding]:
        """
        Analyzes historical invoice amounts for this vendor following Section 23 of the Project Plan[cite: 2]:
        - N < 5:  Cold start (Skip ML / Rules only)[cite: 2]
        - 5 <= N < 30: Heuristic / Z-Score anomaly threshold[cite: 2]
        - N >= 30: Isolation Forest + Z-score validation[cite: 2]
        """
        # Fetch historical invoice totals for this vendor[cite: 2]
        historical_records = (
            db.query(InvoiceRecord.grand_total)
            .filter(InvoiceRecord.raw_vendor_name == vendor_name)
            .all()
        )

        amounts = [float(r[0]) for r in historical_records if r[0] is not None]

        # 1. COLD START (N < 5)[cite: 2]
        if len(amounts) < 5:
            return None

        current_val = float(current_amount)
        avg_amount = float(np.mean(amounts))
        std_amount = float(np.std(amounts))

        # Handle zero standard deviation safely[cite: 2]
        if std_amount == 0.0:
            std_amount = avg_amount * 0.05 if avg_amount > 0 else 1.0

        z_score = (current_val - avg_amount) / std_amount

        # 2. EVALUATE ANOMALY THRESHOLD ACCORDING TO DATA VOLUME[cite: 2]
        is_anomaly = False
        model_note = ""

        if len(amounts) >= 30:
            # Full Isolation Forest for mature vendor history[cite: 2]
            X_train = np.array(amounts).reshape(-1, 1)
            X_test = np.array([[current_val]])
            model = IsolationForest(contamination=0.1, random_state=42)
            model.fit(X_train)
            prediction = model.predict(X_test)[0]
            isolation_score = float(model.decision_function(X_test)[0])
            is_anomaly = (prediction == -1) and (abs(z_score) > 2.0)
            model_note = f", Isolation Score: {isolation_score:.3f}"
        else:
            # Heuristic Z-Score for medium sample size (5-29 invoices)[cite: 2]
            is_anomaly = abs(z_score) > 2.5
            model_note = " (Heuristic Z-Score baseline)"

        if is_anomaly:
            return AuditFinding(
                rule_id="RULE-RISK-001",
                severity=FindingSeverity.HIGH,
                message=(
                    f"Statistical Anomaly Detected: Invoiced amount of INR {current_val:,.2f} "
                    f"deviates significantly from vendor historical average (INR {avg_amount:,.2f}). "
                    f"Z-Score: {z_score:.2f}{model_note}.[cite: 2]"
                ),
                expected_value=f"Historical Average ~ INR {avg_amount:,.2f}",
                observed_value=f"INR {current_val:,.2f}"
            )

        return None