import io
from datetime import datetime, timezone
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from app.database import InvoiceRecord


# ==========================================
# PDF AUDIT CERTIFICATE GENERATOR (POLISHED)
# ==========================================
class AuditCertificateGenerator:
    @staticmethod
    def generate_pdf(invoice: InvoiceRecord) -> bytes:
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=36,
            leftMargin=36,
            topMargin=36,
            bottomMargin=36
        )

        story = []
        styles = getSampleStyleSheet()

        title_style = ParagraphStyle(
            "DocTitle",
            parent=styles["Heading1"],
            fontSize=20,
            leading=24,
            textColor=colors.HexColor("#0F172A"),
            spaceAfter=3
        )

        subtitle_style = ParagraphStyle(
            "DocSubTitle",
            parent=styles["Normal"],
            fontSize=9,
            leading=13,
            textColor=colors.HexColor("#64748B"),
            spaceAfter=12
        )

        cell_header_style = ParagraphStyle(
            "CellHeader",
            parent=styles["Normal"],
            fontSize=8.5,
            leading=11,
            textColor=colors.white,
            fontName="Helvetica-Bold"
        )

        cell_text_style = ParagraphStyle(
            "CellText",
            parent=styles["Normal"],
            fontSize=8,
            leading=11,
            textColor=colors.HexColor("#1E293B")
        )

        code_text_style = ParagraphStyle(
            "CodeText",
            parent=styles["Normal"],
            fontSize=7,
            leading=9,
            fontName="Courier",
            textColor=colors.HexColor("#334155")
        )

        # 1. HEADER
        story.append(Paragraph("AutoAudit-AI Compliance Platform", title_style))
        story.append(Paragraph("DIGITAL INVOICE AUDIT CERTIFICATE & EVIDENCE LEDGER", subtitle_style))
        story.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor("#2563EB"), spaceAfter=12))

        # 2. METADATA TABLE
        verdict_color = {
            "PASS": "#16A34A",
            "REVIEW": "#D97706",
            "FAIL": "#DC2626"
        }.get(invoice.verdict.value, "#64748B")

        meta_data = [
            [
                Paragraph("<b>Audit ID:</b>", cell_text_style), 
                Paragraph(f"AUD-{invoice.id:06d}", cell_text_style),
                Paragraph("<b>Audit Verdict:</b>", cell_text_style),
                Paragraph(f"<font color='{verdict_color}'><b>{invoice.verdict.value}</b></font>", cell_text_style)
            ],
            [
                Paragraph("<b>Invoice Number:</b>", cell_text_style),
                Paragraph(invoice.invoice_number, cell_text_style),
                Paragraph("<b>Audit Timestamp:</b>", cell_text_style),
                Paragraph(invoice.created_at.strftime("%Y-%m-%d %H:%M:%S UTC"), cell_text_style)
            ],
            [
                Paragraph("<b>Vendor Name:</b>", cell_text_style),
                Paragraph(invoice.raw_vendor_name or "N/A", cell_text_style),
                Paragraph("<b>Vendor GSTIN:</b>", cell_text_style),
                Paragraph(invoice.gstin or "N/A", cell_text_style)
            ],
            [
                Paragraph("<b>PO Reference:</b>", cell_text_style),
                Paragraph(invoice.po_number or "None", cell_text_style),
                Paragraph("<b>Invoiced Total:</b>", cell_text_style),
                Paragraph(f"INR {invoice.grand_total:,.2f}", cell_text_style)
            ],
            [
                Paragraph("<b>Document SHA-256:</b>", cell_text_style),
                Paragraph(invoice.file_hash, code_text_style),
                Paragraph("", cell_text_style),
                Paragraph("", cell_text_style)
            ]
        ]

        # Total printable width = 540pt (7.5 inches)
        meta_table = Table(meta_data, colWidths=[105, 165, 105, 165])
        meta_table.setStyle(TableStyle([
            ("SPAN", (1, 4), (3, 4)),  # Span the SHA-256 across remaining columns
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
            ("BOX", (0, 0), (-1, -1), 1, colors.HexColor("#E2E8F0")),
            ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(meta_table)
        story.append(Spacer(1, 12))

        # 3. RULE FINDINGS TABLE
        story.append(Paragraph("<b>Deterministic Audit Findings & Rule Execution:</b>", styles["Heading3"]))
        story.append(Spacer(1, 5))

        findings_rows = [[
            Paragraph("Rule ID", cell_header_style),
            Paragraph("Severity", cell_header_style),
            Paragraph("Details & Explanation", cell_header_style),
            Paragraph("Expected", cell_header_style),
            Paragraph("Observed", cell_header_style)
        ]]

        if invoice.findings:
            for f in invoice.findings:
                sev_color = "#DC2626" if f.severity.value == "CRITICAL" else ("#D97706" if f.severity.value in ("HIGH", "MEDIUM") else "#16A34A")
                findings_rows.append([
                    Paragraph(f"<b>{f.rule_id}</b>", cell_text_style),
                    Paragraph(f"<font color='{sev_color}'><b>{f.severity.value}</b></font>", cell_text_style),
                    Paragraph(f.message, cell_text_style),
                    Paragraph(f.expected_value or "-", cell_text_style),
                    Paragraph(f.observed_value or "-", cell_text_style)
                ])
        else:
            findings_rows.append([
                Paragraph("ALL-RULES", cell_text_style),
                Paragraph("PASS", cell_text_style),
                Paragraph("All mathematical calculations, GSTIN checks, and 3-way match rules passed without warnings.", cell_text_style),
                Paragraph("-", cell_text_style),
                Paragraph("-", cell_text_style)
            ])

        # Widths total 540pt: 90 + 60 + 230 + 80 + 80 = 540
        findings_table = Table(findings_rows, colWidths=[90, 60, 230, 80, 80])
        findings_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E293B")),
            ("BOX", (0, 0), (-1, -1), 1, colors.HexColor("#CBD5E1")),
            ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")])
        ]))
        story.append(findings_table)
        story.append(Spacer(1, 15))

        # 4. INTEGRITY FOOTER
        footer_text = Paragraph(
            "<font color='#94A3B8' size=6.5>"
            "This digital audit report was automatically generated by AutoAudit-AI deterministic rules engine. "
            "The document SHA-256 fingerprint ensures the invoice audited matches the stored binary byte-for-byte. "
            "Generated at " + datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC") +
            "</font>",
            styles["Normal"]
        )
        story.append(footer_text)

        doc.build(story)
        buffer.seek(0)
        return buffer.getvalue()