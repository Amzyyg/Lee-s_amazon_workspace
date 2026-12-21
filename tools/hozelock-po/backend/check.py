import json
import sys
from pathlib import Path

import catalog
import excel
import orders


def _parse_pairs(args: list[str]) -> list[dict]:
    lines = []
    for index in range(0, len(args), 2):
        lines.append({"sku": args[index], "qty": int(args[index + 1])})
    return lines


def preview(args: list[str]) -> None:
    for product in catalog.list_products():
        print(f'{product["sku"]} {product["total_price_usd"]}')
    result = orders.preview({"country_block": "DE", "lines": _parse_pairs(args)})
    print(json.dumps(result, ensure_ascii=False, indent=2))


def export(path: str, args: list[str]) -> None:
    result = orders.preview({"country_block": "DE", "lines": _parse_pairs(args)})
    data = excel.export_xlsx(result)
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    print(f"wrote {path}")
    print(
        f'total_qty {result["total_qty"]} total_cartons {result["total_cartons"]}'
        f' total_amount {result["total_amount"]}'
    )


def main() -> None:
    mode = sys.argv[1]
    if mode == "preview":
        preview(sys.argv[2:])
    elif mode == "export":
        export(sys.argv[2], sys.argv[3:])
    else:
        raise SystemExit(f"unknown mode: {mode}")


if __name__ == "__main__":
    main()
