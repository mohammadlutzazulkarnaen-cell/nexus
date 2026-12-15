"""Generate the NEXUS My Laptop Future Report as a dark-themed PDF using ReportLab."""
from __future__ import annotations

import io
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

PAGE_W, PAGE_H = A4
MARGIN_X = 38
CONTENT_W = PAGE_W - 2 * MARGIN_X

BG = colors.HexColor("#080A0D")
PANEL = colors.HexColor("#11151B")
PANEL_ALT = colors.HexColor("#0D1117")
BORDER = colors.HexColor("#22303A")
TEXT = colors.HexColor("#E5EAF0")
DIM = colors.HexColor("#8B98A9")
ACCENT = colors.HexColor("#65FFB5")
CYAN = colors.HexColor("#42D9FF")
WARN = colors.HexColor("#FFB547")
CRIT = colors.HexColor("#FF5252")
ORANGE = colors.HexColor("#FF8A47")

STATUS_COLORS = {
    "EXCELLENT": "#65FFB5", "READY": "#65FFB5", "GOOD": "#42D9FF",
    "FAIR": "#FFB547", "MODERATE": "#FFB547", "CAUTION": "#FF8A47",
    "CRITICAL": "#FF5252", "LIMITED": "#FF5252",
    "UNKNOWN": "#8B98A9", "INSUFFICIENT DATA": "#8B98A9", "NOT DETECTED": "#42D9FF",
    "DETECTED": "#FFB547", "INSUFFICIENT_DATA": "#8B98A9",
}

REPLACEMENTS = {
    "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "–": "-", "—": "-", "•": "-",
    "’": "'", "‘": "'", "“": '"', "”": '"', "…": "...", "×": "x", "≈": "~",
}


def _safe(text: Any) -> str:
    value = str(text if text is not None else "")
    for old, new in REPLACEMENTS.items():
        value = value.replace(old, new)
    return value


def _esc(text: Any) -> str:
    value = _safe(text)
    try:
        value = value.encode("cp1252", "replace").decode("cp1252")
    except Exception:
        value = value.encode("ascii", "replace").decode("ascii")
    return escape(value)


styles: dict[str, ParagraphStyle] = {}


def _init_styles() -> None:
    styles.clear()
    styles["eyebrow"] = ParagraphStyle("eyebrow", fontName="Helvetica-Bold", fontSize=8, leading=11, textColor=ACCENT)
    styles["title"] = ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=25, leading=29, textColor=TEXT, spaceBefore=4)
    styles["subtitle"] = ParagraphStyle("subtitle", fontName="Helvetica", fontSize=10.5, leading=14, textColor=DIM, spaceBefore=4)
    styles["h2"] = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=TEXT, spaceBefore=12, spaceAfter=2)
    styles["h3"] = ParagraphStyle("h3", fontName="Helvetica-Bold", fontSize=9.5, leading=12, textColor=CYAN, spaceBefore=8, spaceAfter=2)
    styles["body"] = ParagraphStyle("body", fontName="Helvetica", fontSize=9.3, leading=13.6, textColor=TEXT, spaceAfter=5)
    styles["small"] = ParagraphStyle("small", fontName="Helvetica", fontSize=7.8, leading=10.6, textColor=DIM)
    styles["cell"] = ParagraphStyle("cell", fontName="Helvetica", fontSize=8, leading=10.8, textColor=TEXT)
    styles["cell_bold"] = ParagraphStyle("cell_bold", fontName="Helvetica-Bold", fontSize=8, leading=10.8, textColor=TEXT)
    styles["cell_dim"] = ParagraphStyle("cell_dim", fontName="Helvetica", fontSize=8, leading=10.8, textColor=DIM)
    styles["th"] = ParagraphStyle("th", fontName="Helvetica-Bold", fontSize=7.4, leading=9.6, textColor=ACCENT)
    styles["metric_label"] = ParagraphStyle("metric_label", fontName="Helvetica", fontSize=7.2, leading=9.5, textColor=DIM)
    styles["metric_value"] = ParagraphStyle("metric_value", fontName="Helvetica-Bold", fontSize=12.5, leading=15.5, textColor=TEXT)
    styles["bullet"] = ParagraphStyle("bullet", fontName="Helvetica", fontSize=8.6, leading=12.4, textColor=TEXT, leftIndent=10, bulletIndent=0, spaceAfter=3)
    styles["conclusion"] = ParagraphStyle("conclusion", fontName="Helvetica", fontSize=9.8, leading=15.2, textColor=TEXT)


def _para(text: Any, style: str = "cell") -> Paragraph:
    return Paragraph(_esc(text), styles[style])


def _status(text: Any) -> Paragraph:
    value = str(text or "UNKNOWN")
    color = STATUS_COLORS.get(value.upper(), "#8B98A9")
    return Paragraph(f'<font color="{color}"><b>{_esc(value)}</b></font>', styles["cell"])


def _metric(label: str, value: str, color: str | None = None) -> list[Any]:
    color = color or "#E5EAF0"
    return [
        Paragraph(_esc(label.upper()), styles["metric_label"]),
        Spacer(1, 3),
        Paragraph(f'<font color="{color}">{_esc(value)}</font>', styles["metric_value"]),
    ]


def _table(rows: list[list[Any]], col_widths: list[float], header: bool = True, font_size: float | None = None) -> Table:
    table = Table(rows, colWidths=col_widths, repeatRows=1 if header else 0)
    commands = [
        ("BACKGROUND", (0, 0), (-1, 0), PANEL if header else PANEL_ALT),
        ("BACKGROUND", (0, 1 if header else 0), (-1, -1), PANEL_ALT),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
    ]
    if header:
        commands.append(("LINEBELOW", (0, 0), (-1, 0), 0.7, ACCENT))
    table.setStyle(TableStyle(commands))
    return table


def _heading(text: str) -> list[Any]:
    return [Paragraph(_esc(text.upper()), styles["h2"]), HRFlowable(width="100%", thickness=0.6, color=BORDER, spaceBefore=0, spaceAfter=7)]


def _decorate(canvas: Any, doc: Any) -> None:
    canvas.saveState()
    canvas.setFillColor(BG)
    canvas.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
    # Header
    canvas.setFont("Helvetica-Bold", 7.2)
    canvas.setFillColor(ACCENT)
    canvas.drawString(MARGIN_X, PAGE_H - 25, "NEXUS // MY LAPTOP FUTURE REPORT")
    canvas.setFont("Helvetica", 7.2)
    canvas.setFillColor(DIM)
    canvas.drawRightString(PAGE_W - MARGIN_X, PAGE_H - 25, "LOCAL HARDWARE INTELLIGENCE")
    canvas.setStrokeColor(BORDER)
    canvas.setLineWidth(0.5)
    canvas.line(MARGIN_X, PAGE_H - 31, PAGE_W - MARGIN_X, PAGE_H - 31)
    # Footer
    canvas.line(MARGIN_X, 29, PAGE_W - MARGIN_X, 29)
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(DIM)
    info = getattr(doc, "_nexus_footer", "")
    canvas.drawString(MARGIN_X, 19, info or "Generated locally by NEXUS. No data left this computer.")
    canvas.drawRightString(PAGE_W - MARGIN_X, 19, f"Page {doc.page}")
    canvas.restoreState()


def _cell_join(items: list[str], limit: int = 3, max_len: int = 420) -> str:
    text = "\n".join(f"• {str(i).strip()}" for i in items[:limit])
    if len(items) > limit:
        text += f"\n• +{len(items) - limit} more in the NEXUS app"
    return text[:max_len]


def build_report_pdf(report: dict[str, Any]) -> bytes:
    _init_styles()
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4, leftMargin=MARGIN_X, rightMargin=MARGIN_X,
        topMargin=45, bottomMargin=40, title="NEXUS - My Laptop Future Report",
        author="NEXUS", subject="Local hardware assessment",
    )
    doc._nexus_footer = f"Generated locally by NEXUS  |  {_safe(report.get('generated_at_display') or '')}"  # type: ignore[attr-defined]
    story: list[Any] = []

    # ---------------- Cover / summary ----------------
    story.append(Spacer(1, 10))
    story.append(Paragraph("NEXUS // HARDWARE INTELLIGENCE", styles["eyebrow"]))
    story.append(Spacer(1, 5))
    story.append(Paragraph("MY LAPTOP FUTURE REPORT", styles["title"]))
    device = report.get("device") or {}
    device_name = " ".join(x for x in (device.get("manufacturer"), device.get("model")) if x) or device.get("hostname") or "Computer"
    story.append(Paragraph(_esc(f"{device_name}  |  {device.get('hostname') or ''}  |  {device.get('os') or 'Operating system unavailable'}"), styles["subtitle"]))
    story.append(Spacer(1, 5))
    story.append(Paragraph(_esc(f"Prepared for: {report.get('prepared_for') or 'This computer'}   |   Generated: {report.get('generated_at_display') or report.get('generated_at') or ''}"), styles["small"]))
    story.append(Spacer(1, 12))

    cards = report.get("summary_cards") or {}
    def card(label: str, key: str) -> list[Any]:
        item = cards.get(key) or {}
        status = item.get("status") or "UNKNOWN"
        value = str(status)
        if key == "overall_hardware_condition" and item.get("score") is not None:
            value += f" ({float(item['score']):.0f}/100)"
        return _metric(label, value, STATUS_COLORS.get(str(status).upper(), "#E5EAF0"))

    summary_rows = [
        [card("OVERALL HARDWARE CONDITION", "overall_hardware_condition"), card("PRODUCTIVITY READINESS", "productivity_readiness"), card("PROGRAMMING READINESS", "programming_readiness")],
        [card("MULTITASKING READINESS", "multitasking_readiness"), card("STORAGE CONDITION", "storage_condition"), card("BATTERY CONDITION", "battery_condition")],
    ]
    summary_table = Table(summary_rows, colWidths=[CONTENT_W / 3.0] * 3)
    summary_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PANEL_ALT),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 9), ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
    ]))
    story.append(summary_table)
    story.append(Spacer(1, 7))
    upgrade_label = cards.get("upgrade_recommendation", {}).get("status") or report.get("upgrade_label") or "NO UPGRADE REQUIRED NOW"
    story.append(Paragraph(_esc(f"UPGRADE RECOMMENDATION: {upgrade_label}"), ParagraphStyle("up", parent=styles["cell"], fontName="Helvetica-Bold", textColor=ACCENT)))
    story.append(Spacer(1, 12))

    story.extend(_heading("Executive Conclusion"))
    story.append(Paragraph(_esc(report.get("conclusion") or "No conclusion was generated."), styles["conclusion"]))
    story.append(Spacer(1, 8))

    # ---------------- Device information ----------------
    story.extend(_heading("1. Device Information"))
    device_rows = [
        [_para("FIELD", "th"), _para("DETECTED VALUE", "th")],
        [_para("Hostname", "cell_dim"), _para(device.get("hostname") or "Unavailable")],
        [_para("Manufacturer / model", "cell_dim"), _para(device_name)],
        [_para("Device type", "cell_dim"), _para(device.get("device_type") or "Unavailable")],
        [_para("Operating system", "cell_dim"), _para(device.get("os") or "Unavailable")],
        [_para("Architecture", "cell_dim"), _para(device.get("architecture") or "Unavailable")],
        [_para("Processor", "cell_dim"), _para(device.get("cpu") or "Unavailable")],
        [_para("Memory", "cell_dim"), _para(device.get("memory") or "Unavailable")],
        [_para("Graphics", "cell_dim"), _para(device.get("gpu") or "Unavailable")],
        [_para("Storage", "cell_dim"), _para(device.get("storage") or "Unavailable")],
        [_para("BIOS", "cell_dim"), _para(device.get("bios") or "Unavailable")],
        [_para("Report generated", "cell_dim"), _para(report.get("generated_at_display") or report.get("generated_at") or "Unavailable")],
    ]
    story.append(_table(device_rows, [130, CONTENT_W - 130]))

    # ---------------- Hardware inventory ----------------
    story.extend(_heading("2. Hardware Inventory"))
    inv_rows = [[_para("COMPONENT", "th"), _para("SPECIFICATION", "th"), _para("DETECTED VALUE", "th")]]
    for section in report.get("inventory") or []:
        specs = section.get("specs") or []
        if not specs:
            inv_rows.append([_para(section.get("title") or "", "cell_bold"), _para("No data", "cell_dim"), _para("Not available", "cell_dim")])
            continue
        for idx, spec in enumerate(specs):
            inv_rows.append([
                _para(section.get("title") if idx == 0 else "", "cell_bold"),
                _para(spec.get("label") or "", "cell_dim"),
                _para(spec.get("value") or "", "cell"),
            ])
    story.append(_table(inv_rows, [82, 152, CONTENT_W - 82 - 152]))

    # ---------------- Health assessment ----------------
    story.extend(_heading("3. Hardware Health Assessment"))
    overall = report.get("overall_condition") or {}
    overall_line = f"Overall status: {overall.get('status') or 'UNKNOWN'}"
    if overall.get("score") is not None:
        overall_line += f"  |  Condition index: {overall.get('score')}/100"
    story.append(Paragraph(f"<b>{_esc(overall_line)}</b>", styles["body"]))
    story.append(Paragraph(_esc(overall.get("summary") or ""), styles["body"]))
    story.append(Paragraph(_esc(f"Method: {overall.get('method') or 'Weighted condition index from available measured indicators.'}"), styles["small"]))
    story.append(Spacer(1, 6))
    health_rows = [[_para("COMPONENT", "th"), _para("STATUS", "th"), _para("CONFIDENCE", "th"), _para("EVIDENCE AND ASSESSMENT", "th")]]
    for row in (report.get("health") or {}).get("components") or []:
        evidence_items = []
        for entry in row.get("evidence") or []:
            tag = str(entry.get("type") or "").upper()
            text = entry.get("text") or ""
            evidence_items.append(f"[{tag}] {text}" if tag in ("MEASURED", "ESTIMATED", "UNAVAILABLE") else text)
        evidence_text = _cell_join(evidence_items, limit=4, max_len=460)
        cell = f"<b>{_esc(row.get('summary') or '')}</b><br/>{_esc(evidence_text).replace(chr(10), '<br/>')}"
        health_rows.append([
            _para(row.get("name") or "", "cell_bold"),
            _status(row.get("status") or "UNKNOWN"),
            _para(row.get("confidence") or "Not assessed", "cell_dim"),
            Paragraph(cell, styles["cell"]),
        ])
    story.append(_table(health_rows, [72, 64, 56, CONTENT_W - 72 - 64 - 56]))
    story.append(Paragraph("Statuses reflect only available indicators. Utilization or age alone is never treated as damage. UNKNOWN means no usable indicator was exposed.", styles["small"]))

    # ---------------- Performance and longevity ----------------
    story.extend(_heading("4. Performance Snapshot and Useful Performance Lifespan"))
    perf = report.get("performance") or {}
    snapshot_bits = [
        f"CPU utilization {perf.get('cpu_usage_percent'):.1f}%" if perf.get("cpu_usage_percent") is not None else "CPU utilization unavailable",
        f"Memory {perf.get('memory_percent'):.1f}%" if perf.get("memory_percent") is not None else "Memory utilization unavailable",
        f"GPU {perf.get('gpu_utilization_percent'):.1f}%" if perf.get("gpu_utilization_percent") is not None else "GPU utilization unavailable",
        f"CPU temperature {perf.get('cpu_temperature_c'):.1f} C" if perf.get("cpu_temperature_c") is not None else "CPU temperature unavailable",
        f"GPU temperature {perf.get('gpu_temperature_c'):.1f} C" if perf.get("gpu_temperature_c") is not None else "GPU temperature unavailable",
        f"Observation window: {perf.get('history_samples', 0)} samples",
    ]
    story.append(Paragraph(_esc("  |  ".join(snapshot_bits)), styles["small"]))
    story.append(Spacer(1, 5))
    long_rows = [[_para("COMPONENT", "th"), _para("USEFUL PERFORMANCE ESTIMATE", "th"), _para("CONFIDENCE", "th"), _para("EVIDENCE, ASSUMPTIONS AND EXPLANATION", "th")]]
    for key in (report.get("longevity") or {}).get("order") or []:
        item = ((report.get("longevity") or {}).get("items") or {}).get(key) or {}
        if item.get("status") == "ESTIMATED" and item.get("range_years"):
            lo, hi = item["range_years"]
            est = f"{lo:g}-{hi:g} years" if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) else str(item.get("range_label"))
        else:
            est = "INSUFFICIENT DATA"
        text_parts = [item.get("explanation") or ""]
        if item.get("assumptions"):
            text_parts.append("Assumptions: " + " ".join(item["assumptions"][:2]))
        if item.get("limitations"):
            text_parts.append("Limitations: " + " ".join(item["limitations"][:1]))
        body = _esc("\n".join(p for p in text_parts if p))[:700].replace("\n", "<br/>")
        long_rows.append([
            _para(str(key).upper(), "cell_bold"),
            _status("INSUFFICIENT DATA") if est == "INSUFFICIENT DATA" else Paragraph(f'<font color="{STATUS_COLORS.get("GOOD", "#42D9FF")}"><b>{_esc(est)}</b></font>', styles["cell"]),
            _para(item.get("confidence") or "Not estimated", "cell_dim"),
            Paragraph(body, styles["cell"]),
        ])
    story.append(_table(long_rows, [62, 92, 58, CONTENT_W - 62 - 92 - 58]))
    story.append(Paragraph(_esc("Physical lifespan, useful performance lifespan, and reliability are different concepts. These ranges are workload-dependent estimates, not failure dates."), styles["small"]))

    # ---------------- Bottlenecks ----------------
    story.extend(_heading("5. Bottleneck Findings"))
    bottleneck = report.get("bottlenecks") or {}
    story.append(Paragraph(_esc(bottleneck.get("summary") or "No bottleneck data available."), styles["body"]))
    bn_rows = [[_para("CHECK", "th"), _para("STATUS", "th"), _para("EVIDENCE AND EXPLANATION", "th"), _para("RECOMMENDATION", "th")]]
    for finding in bottleneck.get("findings") or []:
        status_label = {"detected": "DETECTED", "not_detected": "NOT DETECTED", "insufficient_data": "INSUFFICIENT DATA"}.get(finding.get("status"), "UNKNOWN")
        body = (finding.get("explanation") or "") + "\n" + _cell_join(finding.get("evidence") or [], limit=2, max_len=320)
        bn_rows.append([
            _para(finding.get("title") or finding.get("component") or "", "cell_bold"),
            _status(status_label),
            Paragraph(_esc(body)[:650].replace("\n", "<br/>"), styles["cell"]),
            _para(str(finding.get("recommendation") or "")[:340], "cell_dim"),
        ])
    story.append(_table(bn_rows, [92, 62, 210, CONTENT_W - 92 - 62 - 210]))

    # ---------------- Future readiness ----------------
    story.extend(_heading("6. Future Readiness"))
    readiness = report.get("readiness") or {}
    story.append(Paragraph(_esc(readiness.get("summary") or "Readiness data is unavailable."), styles["body"]))
    story.append(Paragraph(_esc(f"Profile: {((readiness.get('profile_info') or {}).get('description') or '')} {readiness.get('note') or ''}"), styles["small"]))
    story.append(Spacer(1, 5))
    ready_rows = [[_para("WORKLOAD", "th"), _para("RESULT", "th"), _para("SUPPORTING FINDINGS AND LIMITATIONS", "th"), _para("RECOMMENDED IMPROVEMENTS", "th")]]
    for w in readiness.get("workloads") or []:
        support = " ".join(w.get("supporting") or [])[:260]
        limits = " ".join(w.get("limitations") or [])[:320]
        supports_text = (support + ("\nLimitations: " + limits if limits else "")).strip()
        improvements = "\n".join("• " + str(x) for x in (w.get("improvements") or [])[:3]) or "No improvements required for this rating."
        ready_rows.append([
            _para(w.get("name") or "", "cell_bold"),
            _status(w.get("rating") or "INSUFFICIENT DATA"),
            Paragraph(_esc(supports_text)[:650].replace("\n", "<br/>"), styles["cell"]),
            Paragraph(_esc(improvements)[:520].replace("\n", "<br/>"), styles["cell"]),
        ])
    story.append(_table(ready_rows, [74, 66, 200, CONTENT_W - 74 - 66 - 200]))
    story.append(Paragraph(_esc(readiness.get("disclaimer") or ""), styles["small"]))

    # ---------------- Upgrade recommendations and limitations ----------------
    story.extend(_heading("7. Upgrade Recommendations"))
    for item in report.get("upgrade_recommendations") or []:
        story.append(Paragraph(_esc(item), styles["bullet"], bulletText="•"))
    active_recs = [r for r in (report.get("recommendations") or []) if r.get("recommendation")]
    if active_recs:
        story.append(Paragraph("SYSTEM RECOMMENDATIONS", styles["h3"]))
        for rec in active_recs[:8]:
            evidence = " ".join((rec.get("evidence") or [])[:2])
            text = f"{rec.get('title')}: {rec.get('recommendation')}" + (f" Evidence: {evidence}" if evidence else "")
            story.append(Paragraph(_esc(text), styles["bullet"], bulletText="•"))

    story.extend(_heading("8. Confidence and Data Limitations"))
    data_quality = report.get("data_quality") or {}
    story.append(Paragraph(_esc(f"Overall confidence: {data_quality.get('overall_confidence') or 'Low'}. {data_quality.get('disclaimer') or ''}"), styles["body"]))
    for title, key in (("Measured indicators", "measured"), ("Estimated indicators", "estimated"), ("Unavailable indicators and limitations", "unavailable")):
        entries = data_quality.get(key) or []
        if not entries:
            continue
        story.append(Paragraph(title.upper(), styles["h3"]))
        for entry in entries[:10]:
            story.append(Paragraph(_esc(entry), styles["bullet"], bulletText="•"))

    story.append(Spacer(1, 14))
    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER))
    story.append(Spacer(1, 5))
    story.append(Paragraph(_esc(f"Report generated {report.get('generated_at_display') or ''}. {report.get('engine') or ''}"), styles["small"]))

    doc.build(story, onFirstPage=_decorate, onLaterPages=_decorate)
    return buffer.getvalue()
