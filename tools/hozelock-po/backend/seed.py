import hashlib
import posixpath
import sys
import xml.etree.ElementTree as ET
import zipfile
from decimal import Decimal

import openpyxl

import catalog
import db
import po

DRAWING_PATH = "xl/drawings/drawing1.xml"
DRAWING_RELS_PATH = "xl/drawings/_rels/drawing1.xml.rels"
NS = {
    "xdr": "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def _decimal_text(value) -> str:
    return format(Decimal(str(value)).normalize(), "f")


def read_settings(workbook) -> dict:
    ws = workbook["HZ采购模板"]
    rows = list(ws.iter_rows(min_row=2, max_row=4, max_col=9, values_only=True))
    return {
        "company_cn": str(rows[0][2]),
        "company_en": str(rows[1][2]),
        "brand": str(rows[2][2]),
        "credit_code": str(rows[2][8]),
        "description_prefix": "Flexible Garden Hose",
        "license_rate": "0.275",
        "default_country_block": "DE",
        "currency": "USD",
    }


def _drawing_anchors(archive) -> list[tuple[int, int, bytes]]:
    rels_root = ET.fromstring(archive.read(DRAWING_RELS_PATH))
    targets = {}
    for rel in rels_root:
        targets[rel.get("Id")] = posixpath.normpath(
            posixpath.join("xl/drawings", rel.get("Target"))
        )
    root = ET.fromstring(archive.read(DRAWING_PATH))
    anchors = []
    for tag in ("oneCellAnchor", "twoCellAnchor"):
        for anchor in root.findall(f"xdr:{tag}", NS):
            col = int(anchor.find("xdr:from/xdr:col", NS).text)
            row = int(anchor.find("xdr:from/xdr:row", NS).text)
            embed = anchor.find(".//a:blip", NS).get(f"{{{NS['r']}}}embed")
            anchors.append((col, row, archive.read(targets[embed])))
    return anchors


def seed_products(workbook, archive) -> tuple[int, int]:
    ws = workbook["水管价格表"]
    rows = list(ws.iter_rows(min_row=1, max_row=11, max_col=18, values_only=True))
    header = rows[0]
    accessories = []
    for col in range(9, 18):
        name, qty_text = str(header[col]).rsplit(" × ", 1)
        accessories.append({"name": name.strip(), "qty": int(qty_text.strip())})

    products = []
    color = None
    for r in rows[1:11]:
        if r[0] is not None:
            color = str(r[0]).strip()
        products.append(
            {
                "sku": str(r[1]),
                "color": color,
                "size_ft": int(r[2]),
                "carton_qty": int(r[4]),
                "purchase_rmb": _decimal_text(r[5]),
                "purchase_usd": _decimal_text(r[6]),
            }
        )

    anchors = _drawing_anchors(archive)
    pictures = {}
    cell_images: dict[str, bytes] = {}
    membership: dict[int, dict[int, str]] = {index: {} for index in range(len(products))}
    for col, row, data in anchors:
        if row < 1 or row > len(products):
            continue
        index = row - 1
        if col == 3:
            pictures[index] = data
        elif 9 <= col <= 17:
            filename = f"acc-{hashlib.sha256(data).hexdigest()[:16]}.jpg"
            cell_images[filename] = data
            membership[index][col - 9] = filename
    conn = db.connect()
    try:
        conn.execute("DELETE FROM product_accessories")
        conn.execute("DELETE FROM accessories")
        conn.execute("DELETE FROM products")
        for path in db.pics_dir().glob("*.jpg"):
            path.unlink()
        for filename, data in cell_images.items():
            catalog.save_pic(data, filename)
        accessory_ids = []
        for position, accessory in enumerate(accessories, start=1):
            cursor = conn.execute(
                "INSERT INTO accessories (name, qty, position) VALUES (?, ?, ?)",
                (accessory["name"], accessory["qty"], position),
            )
            accessory_ids.append(cursor.lastrowid)
        license_rate = conn.execute(
            "SELECT license_rate FROM settings WHERE id = 1"
        ).fetchone()[0]
        for index, product in enumerate(products):
            filename = None
            if index in pictures:
                filename = f'{product["sku"]}.jpg'
                catalog.save_pic(pictures[index], filename)
            cursor = conn.execute(
                "INSERT INTO products (sku, color, size_ft, carton_qty, purchase_rmb,"
                " purchase_usd, pic_filename) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    product["sku"],
                    product["color"],
                    product["size_ft"],
                    product["carton_qty"],
                    product["purchase_rmb"],
                    product["purchase_usd"],
                    filename,
                ),
            )
            product_id = cursor.lastrowid
            for accessory_index, pic_filename in membership[index].items():
                conn.execute(
                    "INSERT INTO product_accessories (product_id, accessory_id,"
                    " pic_filename) VALUES (?, ?, ?)",
                    (product_id, accessory_ids[accessory_index], pic_filename),
                )
            _fee, total = po.prices(product["purchase_usd"], license_rate)
            print(f'{product["sku"]} unit_price {po.plain(total)}')
        conn.commit()
    finally:
        conn.close()
    return len(products), len(accessories)


def main() -> None:
    path = sys.argv[1]
    db.init_db()
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        settings = read_settings(workbook)
        conn = db.connect()
        try:
            conn.execute(
                "UPDATE settings SET company_cn = ?, company_en = ?, brand = ?,"
                " credit_code = ?, description_prefix = ?, license_rate = ?,"
                " default_country_block = ?, currency = ? WHERE id = 1",
                (
                    settings["company_cn"],
                    settings["company_en"],
                    settings["brand"],
                    settings["credit_code"],
                    settings["description_prefix"],
                    settings["license_rate"],
                    settings["default_country_block"],
                    settings["currency"],
                ),
            )
            conn.commit()
        finally:
            conn.close()
        with zipfile.ZipFile(path) as archive:
            product_count, accessory_count = seed_products(workbook, archive)
    finally:
        workbook.close()
    print(f"seeded {product_count} products, {accessory_count} accessories")


if __name__ == "__main__":
    main()
