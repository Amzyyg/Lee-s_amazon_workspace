import re
import zipfile
from xml.sax.saxutils import escape
from decimal import Decimal
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.page import PageMargins
from openpyxl.worksheet.properties import PageSetupProperties

import po

NAVY = "1F4E79"
HEADER_BLUE = "DDEBF7"
LABEL_BLUE = "BDD7EE"
BORDER_COLOR = "7F7F7F"

thin = Side(style="thin", color=BORDER_COLOR)
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
BOTTOM_BORDER = Border(bottom=thin)

FILL_NAVY = PatternFill("solid", fgColor=NAVY)
FILL_HEADER = PatternFill("solid", fgColor=HEADER_BLUE)
FILL_LABEL = PatternFill("solid", fgColor=LABEL_BLUE)
FILL_WHITE = PatternFill("solid", fgColor="FFFFFF")

FONT_BASE = Font(name="Calibri", size=10)
FONT_HEADER = Font(name="Calibri", size=10, bold=True)
FONT_WHITE_BOLD = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
FONT_TITLE = Font(name="Calibri", size=22)
FONT_CN = Font(name="Calibri", size=14, bold=True)
FONT_INFO_LABEL = Font(name="Calibri", size=10, bold=True, color=NAVY)

CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
CENTER_NO_WRAP = Alignment(horizontal="center", vertical="center")
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
LEFT_NO_WRAP = Alignment(horizontal="left", vertical="center", indent=1)
INFO_LABEL_ALIGN = Alignment(horizontal="left", vertical="center", wrap_text=True, indent=1)
RIGHT = Alignment(horizontal="right", vertical="center", indent=1)

COL_WIDTHS = {
    "A": 13.5039,
    "B": 12.7031,
    "C": 18.6016,
    "D": 5.91406,
    "E": 19.5039,
    "F": 10.4727,
    "G": 16.1836,
    "H": 8.36328,
    "I": 9.21094,
    "J": 8.00391,
    "K": 19.7109,
    "L": 47.7109,
}

ITEM_HEADERS = [
    "Pack\nConfiguration",
    "CBX-Item No.",
    "Item Description",
    "Pcs. /\nQrt.",
    "Assortment\nStructure",
    "Sales Type",
    "Quantity",
    "Unit\nPrice",
    "Amount",
    "No. of\nCartons",
    "Price per\nCarton",
    "Instructions",
]

TITLE_ROW = 1
COMPANY_CN_ROW = 2
COMPANY_EN_ROW = 3
COMPANY_CODE_ROW = 4
SPACER_ROW = 5
ITEMS_BAR_ROW = 6
ITEM_HEADER_ROW = 7
FIRST_ITEM_ROW = 8


def style_range(
    ws, cell_range, *, fill=None, font=None, alignment=None, border=None, number_format=None
):
    for row in ws[cell_range]:
        if not isinstance(row, tuple):
            row = (row,)
        for cell in row:
            if fill is not None:
                cell.fill = fill
            if font is not None:
                cell.font = font
            if alignment is not None:
                cell.alignment = alignment
            if border is not None:
                cell.border = border
            if number_format is not None:
                cell.number_format = number_format


def merge_cell(ws, cell_range, value=None, **style):
    start, _, end = cell_range.partition(":")
    if end and start != end:
        ws.merge_cells(cell_range)
    if value is not None:
        ws[cell_range.split(":")[0]].value = value
    style_range(ws, cell_range, **style)
    return ws[cell_range.split(":")[0]]


def _cartons_format(value_text: str) -> str:
    value = Decimal(value_text)
    if value == value.to_integral_value():
        return "#,##0"
    return "#,##0.00"


def build_header(ws, snapshot: dict) -> None:
    merge_cell(
        ws,
        f"A{TITLE_ROW}:L{TITLE_ROW}",
        "Purchasing Order to Hozelock",
        font=FONT_TITLE,
        alignment=CENTER,
    )
    ws.row_dimensions[TITLE_ROW].height = 40

    info_rows = [
        (
            COMPANY_CN_ROW,
            "Company (CN)",
            snapshot["company_cn"],
            FONT_CN,
            "PO No.",
            snapshot["po_no"],
            Font(name="Calibri", size=12, bold=True, color=NAVY),
        ),
        (
            COMPANY_EN_ROW,
            "Company (EN)",
            snapshot["company_en"],
            Font(name="Calibri", size=11),
            "Date",
            snapshot["date"],
            Font(name="Calibri", size=11),
        ),
        (
            COMPANY_CODE_ROW,
            "Brand",
            snapshot["brand"],
            Font(name="Calibri", size=11),
            "Unified Social Credit Code",
            snapshot["credit_code"],
            Font(name="Calibri", size=10),
        ),
    ]
    for row, l_label, l_val, l_font, r_label, r_val, r_font in info_rows:
        merge_cell(
            ws, f"A{row}:B{row}", l_label, font=FONT_INFO_LABEL, alignment=INFO_LABEL_ALIGN
        )
        l_cell = merge_cell(
            ws, f"C{row}:F{row}", l_val, font=l_font, alignment=LEFT_NO_WRAP,
            border=BOTTOM_BORDER,
        )
        l_cell.data_type = "s"
        merge_cell(
            ws, f"G{row}:H{row}", r_label, font=FONT_INFO_LABEL, alignment=INFO_LABEL_ALIGN
        )
        r_cell = merge_cell(
            ws, f"I{row}:L{row}", r_val, font=r_font, alignment=LEFT_NO_WRAP,
            border=BOTTOM_BORDER,
        )
        r_cell.data_type = "s"
        if row == COMPANY_EN_ROW:
            r_cell.number_format = "yyyy-mm-dd"
        if row == COMPANY_CN_ROW:
            ws.row_dimensions[row].height = 30
        elif row == COMPANY_CODE_ROW:
            ws.row_dimensions[row].height = 28
        else:
            ws.row_dimensions[row].height = 24

    ws.row_dimensions[SPACER_ROW].height = 8


def build_sheet(ws, snapshot: dict) -> dict[str, str]:
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.tabColor = NAVY
    for col, width in COL_WIDTHS.items():
        ws.column_dimensions[col].width = width

    build_header(ws, snapshot)
    cached: dict[str, str] = {}

    merge_cell(
        ws,
        f"A{ITEMS_BAR_ROW}:L{ITEMS_BAR_ROW}",
        "Items & Prices",
        fill=FILL_NAVY,
        font=FONT_WHITE_BOLD,
        alignment=Alignment(horizontal="left", vertical="center", indent=1),
    )
    ws.row_dimensions[ITEMS_BAR_ROW].height = 24

    for idx, text in enumerate(ITEM_HEADERS, start=1):
        cell = ws.cell(row=ITEM_HEADER_ROW, column=idx, value=text)
        cell.fill = FILL_HEADER
        cell.font = FONT_HEADER
        cell.alignment = CENTER
        cell.border = BORDER
    ws.row_dimensions[ITEM_HEADER_ROW].height = 38

    lines = snapshot["lines"]
    first_row = FIRST_ITEM_ROW
    last_row = first_row + len(lines) - 1
    style_names = [entry["style_name"] for entry in snapshot["style_summary"]]
    style_count = max(len(style_names), 1)

    summary_spacer_row = last_row + 1
    summary_bar_row = summary_spacer_row + 1
    summary_head_row = summary_bar_row + 1
    summary_first_row = summary_head_row + 1
    last_summary_row = summary_first_row + style_count - 1
    gap_row = last_summary_row + 1
    total_row = gap_row + 1
    currency_row = total_row + 1

    summary_rows = list(range(summary_first_row, summary_first_row + len(style_names)))
    formulas = po.excel_formulas(first_row, last_row, summary_rows)

    for r in range(first_row, last_row + 1):
        for c in range(1, 13):
            cell = ws.cell(row=r, column=c)
            cell.border = BORDER
            cell.font = FONT_BASE
            if c == 4:
                cell.alignment = CENTER_NO_WRAP
                cell.number_format = "0"
            elif c in (5, 6):
                cell.alignment = LEFT
            elif c == 7:
                cell.alignment = RIGHT
                cell.number_format = '#,##0" Pcs."'
            elif c == 8:
                cell.alignment = RIGHT
                cell.number_format = "#,##0.00###"
            elif c in (9, 11):
                cell.alignment = RIGHT
                cell.number_format = "#,##0.00"
            elif c == 10:
                cell.alignment = RIGHT
            else:
                cell.alignment = LEFT
        ws.cell(row=r, column=9).value = formulas["amount"][r]
        ws.cell(row=r, column=10).value = formulas["cartons"][r]
        ws.cell(row=r, column=11).value = formulas["price_per_carton"][r]
        ws.row_dimensions[r].height = 42

    for index, line in enumerate(lines):
        r = first_row + index
        pack_cell = ws.cell(row=r, column=1)
        pack_cell.value = line["pack_configuration"]
        pack_cell.data_type = "s"
        sku_cell = ws.cell(row=r, column=2)
        sku_cell.value = line["sku"]
        sku_cell.data_type = "s"
        desc_cell = ws.cell(row=r, column=3)
        desc_cell.value = line["item_description"]
        desc_cell.data_type = "s"
        ws.cell(row=r, column=4).value = line["carton_qty"]
        assortment_cell = ws.cell(row=r, column=5)
        assortment_cell.value = line["assortment_structure"]
        assortment_cell.data_type = "s"
        sales_cell = ws.cell(row=r, column=6)
        sales_cell.value = line["sales_type"]
        sales_cell.data_type = "s"
        ws.cell(row=r, column=7).value = line["qty"]
        ws.cell(row=r, column=8).value = Decimal(line["unit_price"])
        ws.cell(row=r, column=10).number_format = _cartons_format(line["cartons"])
        cached[f"I{r}"] = line["amount"]
        cached[f"J{r}"] = line["cartons"]
        cached[f"K{r}"] = line["price_per_carton"]
        if line["instructions"]:
            instructions_cell = ws.cell(row=r, column=12)
            instructions_cell.value = line["instructions"]
            instructions_cell.data_type = "s"
            ws.row_dimensions[r].height = 78

    ws.row_dimensions[summary_spacer_row].height = 10

    merge_cell(
        ws, f"A{summary_bar_row}:D{summary_bar_row}", "Quantity Summary",
        fill=FILL_NAVY, font=FONT_WHITE_BOLD, alignment=CENTER,
    )
    merge_cell(
        ws, f"E{summary_bar_row}:H{summary_bar_row}", "Style Summary",
        fill=FILL_NAVY, font=FONT_WHITE_BOLD, alignment=CENTER,
    )
    ws.row_dimensions[summary_bar_row].height = 24

    def summary_header(cell_range, text):
        merge_cell(
            ws, cell_range, text, fill=FILL_WHITE, font=FONT_HEADER,
            alignment=LEFT_NO_WRAP, border=BORDER,
        )

    summary_header(f"A{summary_head_row}:A{summary_head_row}", "Country Block")
    summary_header(f"B{summary_head_row}:B{summary_head_row}", "Quantity")
    summary_header(f"C{summary_head_row}:D{summary_head_row}", "No. of Cartons")
    summary_header(f"E{summary_head_row}:F{summary_head_row}", "Style Name")
    summary_header(f"G{summary_head_row}:H{summary_head_row}", "Quantity")
    ws.row_dimensions[summary_head_row].height = 22

    cartons_sum_format = _cartons_format(snapshot["total_cartons"])

    for i in range(style_count):
        row = summary_first_row + i

        a = ws.cell(row=row, column=1)
        a.border = BORDER
        a.font = FONT_BASE
        a.alignment = LEFT_NO_WRAP
        if i == 0:
            a.value = snapshot["country_block"]
            a.data_type = "s"

        b = ws.cell(row=row, column=2)
        if i == 0:
            b.value = formulas["quantity_sum"]
            cached[f"B{row}"] = str(snapshot["total_qty"])
        b.number_format = "#,##0"
        b.border = BORDER
        b.font = FONT_BASE
        b.alignment = RIGHT

        cartons_value = formulas["cartons_sum"] if i == 0 else None
        if i == 0:
            cached[f"C{row}"] = snapshot["total_cartons"]
        merge_cell(
            ws, f"C{row}:D{row}", cartons_value, fill=FILL_WHITE, font=FONT_BASE,
            alignment=RIGHT, border=BORDER, number_format=cartons_sum_format,
        )

        style_name = style_names[i] if i < len(style_names) else None
        style_cell = merge_cell(
            ws, f"E{row}:F{row}", style_name, fill=FILL_WHITE, font=FONT_BASE,
            alignment=LEFT_NO_WRAP, border=BORDER,
        )
        if style_name is not None:
            style_cell.data_type = "s"
            cached[f"G{row}"] = str(snapshot["style_summary"][i]["qty"])
        qty_formula = formulas["style_quantity"].get(row) if style_name is not None else None
        merge_cell(
            ws, f"G{row}:H{row}", qty_formula, fill=FILL_WHITE, font=FONT_BASE,
            alignment=RIGHT, border=BORDER, number_format="#,##0",
        )
        ws.row_dimensions[row].height = 22

    ws.row_dimensions[gap_row].height = 8

    merge_cell(
        ws, f"A{total_row}:B{total_row}", "Total Amount:", fill=FILL_LABEL,
        font=FONT_BASE, alignment=LEFT_NO_WRAP, border=BORDER,
    )
    merge_cell(
        ws, f"C{total_row}:D{total_row}", formulas["total_amount"], fill=FILL_WHITE,
        font=FONT_BASE, alignment=RIGHT, border=BORDER, number_format="#,##0.00",
    )
    merge_cell(
        ws, f"E{total_row}:F{total_row}", "Total Quantity:", fill=FILL_LABEL,
        font=FONT_BASE, alignment=LEFT_NO_WRAP, border=BORDER,
    )
    merge_cell(
        ws, f"G{total_row}:H{total_row}", formulas["total_quantity"], fill=FILL_WHITE,
        font=FONT_BASE, alignment=RIGHT, border=BORDER, number_format="#,##0",
    )
    ws.row_dimensions[total_row].height = 22

    merge_cell(
        ws, f"A{currency_row}:B{currency_row}", "Currency:", fill=FILL_LABEL,
        font=FONT_BASE, alignment=LEFT_NO_WRAP, border=BORDER,
    )
    currency_cell = merge_cell(
        ws, f"C{currency_row}:D{currency_row}", snapshot["currency"], fill=FILL_WHITE,
        font=FONT_BASE, alignment=LEFT_NO_WRAP, border=BORDER,
    )
    currency_cell.data_type = "s"
    merge_cell(
        ws, f"E{currency_row}:F{currency_row}", "Total No. of Cartons:", fill=FILL_LABEL,
        font=FONT_BASE, alignment=LEFT_NO_WRAP, border=BORDER,
    )
    merge_cell(
        ws, f"G{currency_row}:H{currency_row}", formulas["total_cartons"],
        fill=FILL_WHITE, font=FONT_BASE, alignment=RIGHT, border=BORDER,
        number_format=cartons_sum_format,
    )
    ws.row_dimensions[currency_row].height = 22

    ws.print_area = f"A1:L{currency_row}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins = PageMargins(left=0.4, right=0.4, top=0.5, bottom=0.5)
    cached[f"C{total_row}"] = snapshot["total_amount"]
    cached[f"G{total_row}"] = str(snapshot["total_qty"])
    cached[f"G{currency_row}"] = snapshot["total_cartons"]
    return cached


SHEET_XML_PATH = "xl/worksheets/sheet1.xml"


def _inject_cached_results(data: bytes, cached: dict[str, str]) -> bytes:
    out = BytesIO()
    with zipfile.ZipFile(BytesIO(data)) as source, zipfile.ZipFile(out, "w") as target:
        for info in source.infolist():
            content = source.read(info.filename)
            if info.filename == SHEET_XML_PATH:
                xml = content.decode("utf-8")
                for ref, value in cached.items():
                    pattern = re.compile(
                        r'<c r="' + re.escape(ref) + r'"(?=[\s>])[^>]*>.*?</c>', re.S
                    )
                    match = pattern.search(xml)
                    if match is None:
                        raise RuntimeError(f"formula cell {ref} not found in sheet XML")
                    block = match.group(0)
                    filled = re.sub(
                        r"<v\s*/>|<v>\s*</v>",
                        f"<v>{escape(str(value))}</v>",
                        block,
                    )
                    if filled == block:
                        raise RuntimeError(f"formula cell {ref} has no empty <v />")
                    xml = xml[: match.start()] + filled + xml[match.end() :]
                content = xml.encode("utf-8")
            target.writestr(info, content)
    return out.getvalue()


def export_xlsx(snapshot: dict) -> bytes:
    workbook = Workbook()
    ws = workbook.active
    ws.title = "采购单"
    cached = build_sheet(ws, snapshot)
    buffer = BytesIO()
    workbook.save(buffer)
    return _inject_cached_results(buffer.getvalue(), cached)
