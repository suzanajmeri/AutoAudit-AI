
###  AutoAudit AP

AutoAudit AP is an automated accounts payable compliance, reconciliation, and audit platform built for Indian corporate finance and AP teams. It eliminates manual invoice review by deterministically verifying statutory GST compliance, preventing duplicate billing collisions, and generating cryptographic audit logs before payout clearance.


## Key Features

- **Statutory GSTIN Modulus-36 Engine**: Real-time algorithmic verification of Indian GSTIN format, state code, PAN structuring, and Mod-36 checksum character integrity.
- **SHA-256 Duplicate Collision Gate**: Automatically flags duplicate invoice submissions by hashing binary PDF content and cross-referencing vendor/amount pairings against the ledger.
- **OCR & Document Ingestion**: Extracts entity details, line items, and tax breakdowns directly from uploaded invoice PDFs (`pypdf` + regex extraction pipeline).
- **Line-Item Tax Equilibrium**: Computes CGST/SGST/IGST (18% equilibrium baseline) and validates line totals against gross billed amounts.
- **Auditor Adjudication Workbench**: Controller interface to inspect flags, override statuses (`Approve`, `Hold`, `Reject`), and attach immutable audit memos.
- **Admin Telemetry & Session Governance**: Tracks active controller sessions, precise time-in-session durations, and an immutable action log (`LOGIN`, `MANUAL_CREATE`, `INSPECTED`, `STATUS_CHANGE`, `INVOICE_PURGED`).
- **Cryptographic Clearance Memorandums**: Generates downloadable, tamper-evident PDF clearance attestation memos client-side via `pdf-lib`.


## Tech Stack

- **Backend**: FastAPI (Python 3.11+), Uvicorn, Pydantic v2
- **Database**: SQLite with Write-Ahead Logging (`WAL` mode enabled for concurrency)
- **Frontend**: React 18, Vite, Tailwind CSS, Lucide React, Recharts
- **PDF & Document Processing**: `pypdf`, `pdf-lib`
- **Testing**: Pytest, HTTPX


## Project Structure

text
AutoAudit-AI/
├── app/
│   ├── __init__.py
│   └── main.py                # FastAPI endpoints, rules engine, telemetry
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── api.js             # API client & fetch abstractions
│   │   ├── App.jsx            # Workbench, ledger, analytics & adjudication UI
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
├── test_backend.py            # Automated test suite (7 core compliance tests)
├── requirements.txt           # Python dependencies
├── pytest.ini
├── autoaudit.db               # SQLite ledger storage
└── run_production.bat         # Windows one-click production launcher


## Getting Started

### Prerequisites

* Python 3.10 or higher
* Node.js 18+ and npm
* Git

### 1. Backend Setup

bash
# Clone the repository
git clone [https://github.com/your-username/AutoAudit-AI.git](https://github.com/your-username/AutoAudit-AI.git)
cd AutoAudit-AI

# Create and activate virtual environment
python -m venv venv

# Windows (PowerShell)
.\venv\Scripts\Activate.ps1
# Windows (CMD)
.\venv\Scripts\activate.bat
# Linux / macOS
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Start the API server
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000


The Swagger OpenAPI documentation will be live at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### 2. Frontend Setup

Open a second terminal window:

bash
cd AutoAudit-AI/frontend

# Install dependencies
npm install

# Run the Vite development server
npm run dev


Visit [http://localhost:5173](http://localhost:5173) in your browser.


## Running the Automated Test Suite

The test suite validates compliance calculation accuracy, duplicate blocking, adjudication endpoints, and database connection handling under concurrency:

bash
pytest -v test_backend.py


Expected output:

text
test_backend.py::test_01_health_check PASSED
test_backend.py::test_02_gstin_modulus_36_logic PASSED
test_backend.py::test_03_invoices_list_endpoint PASSED
test_backend.py::test_04_manual_invoice_creation_and_rules PASSED
test_backend.py::test_05_duplicate_collision_prevention PASSED
test_backend.py::test_06_adjudication_status_patch PASSED
test_backend.py::test_07_ai_assistant_query PASSED
============================== 7 passed in 2.23s ==============================

## User Roles & Credentials

The platform includes isolated role-based access control based on authenticated corporate email credentials:

| Role                     | Email Example        | Access Level |
| ------------------------ | -------------------- | ------------ |
| **System Administrator** | `admin@autoaudit.ai` | Full AP Ledger, Adjudication, Clearance Export, and Admin Oversight Telemetry Panel |
| **Audit Controller**     | `controller@autoaudit.ai` | Ledger Review, PDF Ingestion, Adjudication Workbench, Personal Audit Trail |
| **QA / Tester**          | `tester@autoaudit.ai` | Standard ledger access and invoice creation |

> **Note:** Password can be set to any test string of 4 or more characters.


## Keyboard Shortcuts

The console supports native desktop keyboard shortcuts for high-speed AP review:

| Shortcut | Description |
| -------- | ----------- |
| Ctrl + K | Focus global ledger search |
| N        | Open manual invoice entry / document dropzone |
| A        | Toggle AP Intelligence Assistant drawer |
| 1        | Overview & metrics dashboard |
| 2        | Invoices ledger |
| 3        | Personal audit trail |
| 4        | Statutory tax & filings |
| 5        | Compliance rule configuration |
| 6        | Admin Oversight panel *(admin accounts only)* |
| ?        | Open shortcut reference modal |
| Esc      | Dismiss active modals / drawers |


## Production Deployment

### Option A: Local Enterprise Deployment (Windows)

Double-click `run_production.bat` in the project root to spin up both the FastAPI backend and preview frontend automatically in isolated background shells.

### Option B: Cloud Architecture

* **Backend**: Deploy FastAPI on a Python container host (Render, Railway, or AWS EC2). SQLite WAL handles single-node concurrent persistence.
* **Frontend**: Compile the production bundle via `npm run build` and deploy `/dist` to Cloudflare Pages, Vercel, or AWS S3/CloudFront. Set `VITE_API_BASE_URL` in your frontend environment settings to point to your live backend domain.

