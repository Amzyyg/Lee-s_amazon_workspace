from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction
from typing import Optional

CENT = Decimal("0.01")


def _dec(value) -> Decimal:
    return value if isinstance(value, Decimal) else Decimal(str(value))


def plain(value) -> str:
    text = format(_dec(value).normalize(), "f")
    if "." not in text:
        return text + ".00"
    whole, frac = text.split(".")
    if len(frac) < 2:
        frac = frac.ljust(2, "0")
    return whole + "." + frac


def money(value) -> str:
    return format(_dec(value).quantize(CENT, rounding=ROUND_HALF_UP), "f")


def cartons_text(value) -> str:
    quantized = _dec(value).quantize(CENT, rounding=ROUND_HALF_UP)
    return format(quantized.normalize(), "f")


def prices(purchase_usd, license_rate, manual_license_fee_usd=None) -> tuple[Decimal, Decimal]:
    usd = _dec(purchase_usd)
    if manual_license_fee_usd is not None:
        fee = _dec(manual_license_fee_usd)
        return fee, usd + fee
    rate = _dec(license_rate)
    fee_exact = usd * rate
    fee_rounded = fee_exact.quantize(CENT, rounding=ROUND_HALF_UP)
    fee = min(fee_exact, fee_rounded)
    return fee, usd + fee


def _instructions(purchase_usd: Decimal, fee: Decimal, qty: int) -> str:
    qty_d = Decimal(qty)
    manufacturing = (purchase_usd * qty_d).quantize(CENT, rounding=ROUND_HALF_UP)
    fee_total = (fee * qty_d).quantize(CENT, rounding=ROUND_HALF_UP)
    return (
        "purchasing price of USD includes:\n"
        f"manufacturing price: {manufacturing} USD\n"
        f"fee to Hozelock: {fee_total} USD"
    )


def line_display(settings, product, ordered_accessories) -> dict:
    selected = set(product["accessory_ids"])
    labels = [
        f'{accessory["name"]} × {accessory["qty"]}'
        for accessory in ordered_accessories
        if accessory["id"] in selected
    ]
    carton_qty = int(product["carton_qty"])
    style_name = f'{product["color"].lower()}, {product["size_ft"]}FT'
    return {
        "pack_configuration": "\\".join(labels),
        "item_description": f'{settings["description_prefix"]} {product["size_ft"]}FT',
        "carton_qty": carton_qty,
        "assortment_structure": f"{style_name}: {carton_qty}",
        "sales_type": "Sales Unit",
    }


def build_po(
    settings: dict,
    products: list[dict],
    accessories: list[dict],
    draft: dict,
    po_no: str,
    po_date: str,
) -> dict:
    input_lines = draft["lines"]
    if not input_lines:
        raise ValueError("请至少选择一个SKU")
    seen: set[str] = set()
    for item in input_lines:
        sku = item["sku"]
        if sku in seen:
            raise ValueError(f"SKU不能重复: {sku}")
        seen.add(sku)
        qty = item["qty"]
        if isinstance(qty, bool) or not isinstance(qty, int) or qty <= 0:
            raise ValueError(f"数量必须为正整数: {sku}")

    product_by_sku = {product["sku"]: product for product in products}
    ordered_accessories = sorted(accessories, key=lambda a: a["position"])
    license_rate = settings["license_rate"]

    lines = []
    style_totals: dict[str, int] = {}
    total_qty = 0
    total_cartons = Fraction(0)
    total_amount = Decimal("0")

    for item in input_lines:
        sku = item["sku"]
        qty = item["qty"]
        product = product_by_sku.get(sku)
        if product is None:
            raise ValueError(f"未知SKU: {sku}")

        purchase_usd = _dec(product["purchase_usd"])
        fee, unit_price = prices(
            purchase_usd, license_rate, product.get("manual_license_fee_usd")
        )
        qty_d = Decimal(qty)
        amount = qty_d * unit_price
        carton_qty = int(product["carton_qty"])
        cartons = Fraction(qty, carton_qty)
        price_per_carton = unit_price * Decimal(carton_qty)

        display = line_display(settings, product, ordered_accessories)
        warning: Optional[str] = None
        if qty % carton_qty:
            warning = f"数量 {qty} 不是箱规 {carton_qty} 的整数倍"

        style_name = f'{product["color"].lower()}, {product["size_ft"]}FT'
        style_totals[style_name] = style_totals.get(style_name, 0) + qty
        total_qty += qty
        total_cartons += cartons
        total_amount += amount

        lines.append(
            {
                "sku": sku,
                "qty": qty,
                **display,
                "unit_price": plain(unit_price),
                "amount": money(amount),
                "cartons": cartons_text(
                    Decimal(cartons.numerator) / Decimal(cartons.denominator)
                ),
                "price_per_carton": money(price_per_carton),
                "instructions": _instructions(purchase_usd, fee, qty),
                "warning": warning,
            }
        )

    return {
        "company_cn": settings["company_cn"],
        "company_en": settings["company_en"],
        "brand": settings["brand"],
        "credit_code": settings["credit_code"],
        "po_no": po_no,
        "date": po_date,
        "currency": settings["currency"],
        "lines": lines,
        "country_block": draft["country_block"],
        "style_summary": [
            {"style_name": name, "qty": qty} for name, qty in style_totals.items()
        ],
        "total_qty": total_qty,
        "total_cartons": cartons_text(
            Decimal(total_cartons.numerator) / Decimal(total_cartons.denominator)
        ),
        "total_amount": money(total_amount),
    }


def excel_formulas(first_row: int, last_row: int, summary_rows: list[int]) -> dict:
    item_rows = range(first_row, last_row + 1)
    return {
        "amount": {
            r: f'=IF(OR(G{r}="",H{r}=""),"",G{r}*H{r})' for r in item_rows
        },
        "cartons": {
            r: f'=IF(OR(G{r}="",D{r}=""),"",G{r}/D{r})' for r in item_rows
        },
        "price_per_carton": {
            r: f'=IF(OR(J{r}="",I{r}=""),"",I{r}/J{r})' for r in item_rows
        },
        "quantity_sum": (
            f'=IF(COUNT(G{first_row}:G{last_row})=0,"",'
            f"SUM(G{first_row}:G{last_row}))"
        ),
        "cartons_sum": (
            f'=IF(COUNT(J{first_row}:J{last_row})=0,"",'
            f"SUM(J{first_row}:J{last_row}))"
        ),
        "style_quantity": {
            r: (
                f'=SUMPRODUCT(--($E${first_row}:$E${last_row}=E{r}&": "&'
                f"$D${first_row}:$D${last_row}),$G${first_row}:$G${last_row})"
            )
            for r in summary_rows
        },
        "total_amount": (
            f'=IF(COUNT(I{first_row}:I{last_row})=0,"",'
            f"SUM(I{first_row}:I{last_row}))"
        ),
        "total_quantity": (
            f'=IF(COUNT(G{first_row}:G{last_row})=0,"",'
            f"SUM(G{first_row}:G{last_row}))"
        ),
        "total_cartons": (
            f'=IF(COUNT(J{first_row}:J{last_row})=0,"",'
            f"SUM(J{first_row}:J{last_row}))"
        ),
    }
