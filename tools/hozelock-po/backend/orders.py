import hashlib
import json
from datetime import date, datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Response

import db
import excel
import po
from auth import require_access, require_admin

SHANGHAI = ZoneInfo("Asia/Shanghai")


def _today() -> date:
    return datetime.now(SHANGHAI).date()


def _settings(conn) -> dict:
    row = conn.execute(
        "SELECT company_cn, company_en, brand, credit_code, description_prefix,"
        " license_rate, default_country_block, currency FROM settings WHERE id = 1"
    ).fetchone()
    return dict(row)


def _products(conn) -> list[dict]:
    result = []
    for row in conn.execute("SELECT * FROM products ORDER BY id").fetchall():
        accessory_ids = [
            link["accessory_id"]
            for link in conn.execute(
                "SELECT accessory_id FROM product_accessories WHERE product_id = ?"
                " ORDER BY accessory_id",
                (row["id"],),
            )
        ]
        result.append(
            {
                "id": row["id"],
                "sku": row["sku"],
                "color": row["color"],
                "size_ft": row["size_ft"],
                "carton_qty": row["carton_qty"],
                "purchase_usd": row["purchase_usd"],
                "accessory_ids": accessory_ids,
                "manual_license_fee_usd": row["manual_license_fee_usd"],
                "pic_filename": row["pic_filename"],
            }
        )
    return result


def _accessories(conn) -> list[dict]:
    return [
        dict(row)
        for row in conn.execute(
            "SELECT id, name, qty, position FROM accessories ORDER BY position, id"
        )
    ]


def _next_batch(conn, yymm: str) -> int:
    row = conn.execute(
        "SELECT MAX(batch) FROM orders WHERE po_no LIKE ?", (f"Y{yymm}-%",)
    ).fetchone()
    return (row[0] or 0) + 1


def _provisional_po_no(conn, today: date) -> str:
    yymm = today.strftime("%y%m")
    return f"Y{yymm}-{_next_batch(conn, yymm):02d}"


def _fingerprint(snapshot: dict) -> str:
    content = {k: v for k, v in snapshot.items() if k not in ("po_no", "date")}
    text = json.dumps(content, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def generator() -> dict:
    conn = db.connect()
    try:
        settings = _settings(conn)
        products = _products(conn)
        accessories = _accessories(conn)
        today = _today()
        po_no = _provisional_po_no(conn, today)
    finally:
        conn.close()
    choices = []
    for product in products:
        display = po.line_display(settings, product, accessories)
        choices.append(
            {
                "sku": product["sku"],
                "color": product["color"],
                "size_ft": product["size_ft"],
                "pic_url": (
                    f'/api/pics/{product["pic_filename"]}'
                    if product["pic_filename"]
                    else None
                ),
                "pack_configuration": display["pack_configuration"],
                "item_description": display["item_description"],
                "carton_qty": display["carton_qty"],
                "assortment_structure": display["assortment_structure"],
                "sales_type": display["sales_type"],
            }
        )
    return {
        "company_cn": settings["company_cn"],
        "company_en": settings["company_en"],
        "brand": settings["brand"],
        "credit_code": settings["credit_code"],
        "po_no": po_no,
        "date": today.isoformat(),
        "currency": settings["currency"],
        "default_country_block": settings["default_country_block"],
        "products": choices,
    }


def preview(draft: dict) -> dict:
    conn = db.connect()
    try:
        today = _today()
        po_no = _provisional_po_no(conn, today)
        try:
            snapshot = po.build_po(
                _settings(conn),
                _products(conn),
                _accessories(conn),
                draft,
                po_no,
                today.isoformat(),
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        return {**snapshot, "fingerprint": _fingerprint(snapshot)}
    finally:
        conn.close()


def save_order(draft: dict) -> dict:
    conn = db.connect()
    conn.isolation_level = None
    try:
        conn.execute("BEGIN IMMEDIATE")
        try:
            today = _today()
            yymm = today.strftime("%y%m")
            batch = _next_batch(conn, yymm)
            po_no = f"Y{yymm}-{batch:02d}"
            try:
                snapshot = po.build_po(
                    _settings(conn),
                    _products(conn),
                    _accessories(conn),
                    draft,
                    po_no,
                    today.isoformat(),
                )
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc))
            expected = draft.get("expected_fingerprint")
            if expected is not None and expected != _fingerprint(snapshot):
                raise HTTPException(status_code=409, detail="价格、配件或表头已变动，请核对刷新后的预览再保存")
            cursor = conn.execute(
                "INSERT INTO orders (po_no, date, batch, snapshot_json)"
                " VALUES (?, ?, ?, ?)",
                (
                    po_no,
                    today.isoformat(),
                    batch,
                    json.dumps(snapshot, ensure_ascii=False),
                ),
            )
            order_id = cursor.lastrowid
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()
    return {**snapshot, "id": order_id}


def _load_order(conn, order_id: int) -> dict:
    row = conn.execute(
        "SELECT id, snapshot_json FROM orders WHERE id = ?", (order_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    snapshot = json.loads(row["snapshot_json"])
    return {**snapshot, "id": row["id"]}


def list_orders(
    po_no: Optional[str] = None,
    sku: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> list[dict]:
    conn = db.connect()
    try:
        rows = conn.execute(
            "SELECT id, po_no, date, snapshot_json FROM orders ORDER BY id DESC"
        ).fetchall()
    finally:
        conn.close()
    records = []
    for row in rows:
        if po_no and po_no not in row["po_no"]:
            continue
        if date_from and row["date"] < date_from:
            continue
        if date_to and row["date"] > date_to:
            continue
        snapshot = json.loads(row["snapshot_json"])
        lines = [
            {"sku": line["sku"], "qty": line["qty"]} for line in snapshot["lines"]
        ]
        if sku and not any(line["sku"] == sku for line in lines):
            continue
        records.append(
            {
                "id": row["id"],
                "po_no": row["po_no"],
                "date": row["date"],
                "lines": lines,
                "total_qty": snapshot["total_qty"],
            }
        )
    return records


def get_order(order_id: int) -> dict:
    conn = db.connect()
    try:
        return _load_order(conn, order_id)
    finally:
        conn.close()


def delete_order(order_id: int) -> dict:
    conn = db.connect()
    try:
        cursor = conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
        conn.commit()
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="订单不存在")
        return {"ok": True}
    finally:
        conn.close()


def download_order(order_id: int) -> Response:
    conn = db.connect()
    try:
        snapshot = _load_order(conn, order_id)
    finally:
        conn.close()
    content = excel.export_xlsx(snapshot)
    filename = f"Hozelock PO {snapshot['po_no']}.xlsx"
    return Response(
        content=content,
        media_type=(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


router = APIRouter(dependencies=[Depends(require_access)])

router.get("/api/generator")(generator)
router.post("/api/preview")(preview)
router.post("/api/orders")(save_order)
router.get("/api/orders")(list_orders)
router.get("/api/orders/{order_id}")(get_order)
router.get("/api/orders/{order_id}/xlsx")(download_order)
router.delete("/api/orders/{order_id}", dependencies=[Depends(require_admin)])(
    delete_order
)
