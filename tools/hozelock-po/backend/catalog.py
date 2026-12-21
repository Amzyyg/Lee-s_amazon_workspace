import base64
import hashlib
import re
import uuid
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation
from io import BytesIO
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from PIL import Image
from pydantic import BaseModel

import db
import po
from auth import require_access, require_admin


class AccessoryInput(BaseModel):
    name: str
    qty: int
    position: int


class ProductInput(BaseModel):
    sku: str
    color: str
    size_ft: int
    carton_qty: int
    purchase_rmb: str
    purchase_usd: str
    accessory_ids: list[int]
    pic_data_url: Optional[str] = None


class Settings(BaseModel):
    company_cn: str
    company_en: str
    brand: str
    credit_code: str
    description_prefix: str
    license_rate: str
    default_country_block: str
    currency: str


class CellPicInput(BaseModel):
    pic_data_url: Optional[str]


class LicenseFeeInput(BaseModel):
    license_fee_usd: Optional[str]


@contextmanager
def _connect():
    conn = db.connect()
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def _parse_decimal(value: str, label: str) -> Decimal:
    try:
        parsed = Decimal(value)
    except InvalidOperation:
        raise HTTPException(status_code=422, detail=f"{label}不是有效数字")
    if not parsed.is_finite():
        raise HTTPException(status_code=422, detail=f"{label}不是有效数字")
    return parsed


def _decode_image(data_url: str) -> bytes:
    try:
        encoded = data_url.split(",", 1)[1] if data_url.startswith("data:") else data_url
        raw = base64.b64decode(encoded)
        Image.open(BytesIO(raw)).verify()
    except (ValueError, OSError):
        raise HTTPException(status_code=422, detail="图片无法解析")
    return raw


def _validate_accessory(payload: AccessoryInput) -> None:
    if not payload.name.strip():
        raise HTTPException(status_code=422, detail="配件名称不能为空")
    if payload.qty <= 0:
        raise HTTPException(status_code=422, detail="配件数量必须为正整数")
    if payload.position <= 0:
        raise HTTPException(status_code=422, detail="位置必须为正整数")


def _validate_product(conn, payload: ProductInput) -> Optional[bytes]:
    if not payload.sku.strip():
        raise HTTPException(status_code=422, detail="SKU不能为空")
    if not payload.color.strip():
        raise HTTPException(status_code=422, detail="颜色不能为空")
    if payload.size_ft <= 0:
        raise HTTPException(status_code=422, detail="尺寸必须为正整数")
    if payload.carton_qty <= 0:
        raise HTTPException(status_code=422, detail="箱规必须为正整数")
    if _parse_decimal(payload.purchase_rmb, "采购价RMB") < 0:
        raise HTTPException(status_code=422, detail="采购价RMB不能为负数")
    usd = _parse_decimal(payload.purchase_usd, "采购价USD")
    if usd < 0:
        raise HTTPException(status_code=422, detail="采购价USD不能为负数")
    if usd.normalize().as_tuple().exponent < -2:
        raise HTTPException(status_code=422, detail="采购价USD最多两位小数")
    for accessory_id in payload.accessory_ids:
        exists = conn.execute(
            "SELECT 1 FROM accessories WHERE id = ?", (accessory_id,)
        ).fetchone()
        if not exists:
            raise HTTPException(status_code=422, detail=f"配件不存在: {accessory_id}")
    if payload.pic_data_url is not None:
        return _decode_image(payload.pic_data_url)
    return None


def _read_settings(conn) -> dict:
    row = conn.execute(
        "SELECT company_cn, company_en, brand, credit_code, description_prefix,"
        " license_rate, default_country_block, currency FROM settings WHERE id = 1"
    ).fetchone()
    return dict(row)


def _accessory_view(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "qty": row["qty"],
        "position": row["position"],
    }


def _pic_url(filename: Optional[str]) -> Optional[str]:
    if filename:
        return f"/api/pics/{filename}"
    return None


def _product_view(conn, row) -> dict:
    license_rate = _read_settings(conn)["license_rate"]
    fee, total = po.prices(
        row["purchase_usd"], license_rate, row["manual_license_fee_usd"]
    )
    accessory_ids = [
        link["accessory_id"]
        for link in conn.execute(
            "SELECT accessory_id FROM product_accessories WHERE product_id = ?"
            " ORDER BY accessory_id",
            (row["id"],),
        )
    ]
    accessory_pics = {
        str(link["accessory_id"]): _pic_url(link["pic_filename"])
        for link in conn.execute(
            "SELECT accessory_id, pic_filename FROM product_accessories"
            " WHERE product_id = ? AND pic_filename IS NOT NULL"
            " ORDER BY accessory_id",
            (row["id"],),
        )
    }
    return {
        "id": row["id"],
        "sku": row["sku"],
        "color": row["color"],
        "size_ft": row["size_ft"],
        "carton_qty": row["carton_qty"],
        "purchase_rmb": row["purchase_rmb"],
        "purchase_usd": row["purchase_usd"],
        "accessory_ids": accessory_ids,
        "pic_url": _pic_url(row["pic_filename"]),
        "accessory_pics": accessory_pics,
        "license_fee_usd": po.plain(fee),
        "license_fee_manual": row["manual_license_fee_usd"] is not None,
        "total_price_usd": po.plain(total),
    }


def save_pic(data, filename: str) -> str:
    if isinstance(data, str):
        encoded = data.split(",", 1)[1] if data.startswith("data:") else data
        raw = base64.b64decode(encoded)
    else:
        raw = data
    image = Image.open(BytesIO(raw))
    if image.mode in ("RGBA", "LA", "P"):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        image = background
    else:
        image = image.convert("RGB")
    image.thumbnail((800, 800), Image.Resampling.LANCZOS)
    image.save(db.pics_dir() / filename, format="JPEG", quality=85, optimize=True)
    return filename


def _remove_pic(filename: Optional[str]) -> None:
    if filename:
        (db.pics_dir() / filename).unlink(missing_ok=True)


products = APIRouter(prefix="/api/products", dependencies=[Depends(require_admin)])


@products.get("")
def list_products() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM products ORDER BY id").fetchall()
        return [_product_view(conn, row) for row in rows]


@products.post("")
def create_product(payload: ProductInput) -> dict:
    with _connect() as conn:
        pic_bytes = _validate_product(conn, payload)
        sku = payload.sku.strip()
        if conn.execute(
            "SELECT 1 FROM products WHERE sku = ?", (sku,)
        ).fetchone():
            raise HTTPException(status_code=409, detail="SKU已存在")
        cursor = conn.execute(
            "INSERT INTO products (sku, color, size_ft, carton_qty, purchase_rmb,"
            " purchase_usd, pic_filename) VALUES (?, ?, ?, ?, ?, ?, NULL)",
            (
                sku,
                payload.color.strip(),
                payload.size_ft,
                payload.carton_qty,
                str(_parse_decimal(payload.purchase_rmb, "采购价RMB")),
                str(_parse_decimal(payload.purchase_usd, "采购价USD")),
            ),
        )
        product_id = cursor.lastrowid
        for accessory_id in payload.accessory_ids:
            conn.execute(
                "INSERT INTO product_accessories (product_id, accessory_id)"
                " VALUES (?, ?)",
                (product_id, accessory_id),
            )
        if payload.pic_data_url is not None:
            filename = save_pic(pic_bytes, f"{uuid.uuid4().hex}.jpg")
            conn.execute(
                "UPDATE products SET pic_filename = ? WHERE id = ?",
                (filename, product_id),
            )
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        return _product_view(conn, row)


@products.put("/{product_id}")
def update_product(product_id: int, payload: ProductInput) -> dict:
    old_pic = None
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="产品不存在")
        pic_bytes = _validate_product(conn, payload)
        sku = payload.sku.strip()
        if conn.execute(
            "SELECT 1 FROM products WHERE sku = ? AND id != ?",
            (sku, product_id),
        ).fetchone():
            raise HTTPException(status_code=409, detail="SKU已存在")
        conn.execute(
            "UPDATE products SET sku = ?, color = ?, size_ft = ?, carton_qty = ?,"
            " purchase_rmb = ?, purchase_usd = ? WHERE id = ?",
            (
                sku,
                payload.color.strip(),
                payload.size_ft,
                payload.carton_qty,
                str(_parse_decimal(payload.purchase_rmb, "采购价RMB")),
                str(_parse_decimal(payload.purchase_usd, "采购价USD")),
                product_id,
            ),
        )
        existing = {
            link["accessory_id"]
            for link in conn.execute(
                "SELECT accessory_id FROM product_accessories WHERE product_id = ?",
                (product_id,),
            )
        }
        wanted = set(payload.accessory_ids)
        for accessory_id in existing - wanted:
            conn.execute(
                "DELETE FROM product_accessories WHERE product_id = ? AND accessory_id = ?",
                (product_id, accessory_id),
            )
        for accessory_id in wanted - existing:
            conn.execute(
                "INSERT INTO product_accessories (product_id, accessory_id)"
                " VALUES (?, ?)",
                (product_id, accessory_id),
            )
        if "pic_data_url" in payload.model_fields_set:
            old_pic = row["pic_filename"]
            filename = None
            if payload.pic_data_url is not None:
                filename = save_pic(pic_bytes, f"{uuid.uuid4().hex}.jpg")
            conn.execute(
                "UPDATE products SET pic_filename = ? WHERE id = ?",
                (filename, product_id),
            )
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        result = _product_view(conn, row)
    _remove_pic(old_pic)
    return result


@products.delete("/{product_id}")
def delete_product(product_id: int) -> dict:
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="产品不存在")
        conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        pic_filename = row["pic_filename"]
    _remove_pic(pic_filename)
    return {"ok": True}


@products.put("/{product_id}/accessories/{accessory_id}/pic")
def update_accessory_pic(
    product_id: int, accessory_id: int, payload: CellPicInput
) -> dict:
    with _connect() as conn:
        product = conn.execute(
            "SELECT id FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        link = conn.execute(
            "SELECT 1 FROM product_accessories WHERE product_id = ? AND accessory_id = ?",
            (product_id, accessory_id),
        ).fetchone()
        if product is None or link is None:
            raise HTTPException(status_code=404, detail="产品未勾选该配件")
        filename = None
        if payload.pic_data_url is not None:
            raw = _decode_image(payload.pic_data_url)
            filename = f"acc-{hashlib.sha256(raw).hexdigest()[:16]}.jpg"
            if not (db.pics_dir() / filename).exists():
                save_pic(raw, filename)
        conn.execute(
            "UPDATE product_accessories SET pic_filename = ?"
            " WHERE product_id = ? AND accessory_id = ?",
            (filename, product_id, accessory_id),
        )
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        return _product_view(conn, row)


@products.put("/{product_id}/license-fee")
def update_license_fee(product_id: int, payload: LicenseFeeInput) -> dict:
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="产品不存在")
        stored = None
        if payload.license_fee_usd is not None:
            fee = _parse_decimal(payload.license_fee_usd, "授权费")
            if fee < 0:
                raise HTTPException(status_code=422, detail="授权费不能为负数")
            if fee.as_tuple().exponent < -2:
                raise HTTPException(status_code=422, detail="授权费最多两位小数")
            if fee.adjusted() >= 9:
                raise HTTPException(status_code=422, detail="授权费数值过大")
            stored = str(abs(fee))
        conn.execute(
            "UPDATE products SET manual_license_fee_usd = ? WHERE id = ?",
            (stored, product_id),
        )
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
        return _product_view(conn, row)


PIC_FILENAME = re.compile(r"[A-Za-z0-9_.-]+\.jpg")


pics = APIRouter(prefix="/api/pics", dependencies=[Depends(require_access)])


@pics.get("/{filename}")
def get_pic(filename: str) -> Response:
    if not PIC_FILENAME.fullmatch(filename):
        raise HTTPException(status_code=404, detail="图片不存在")
    path = db.pics_dir() / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="图片不存在")
    return Response(
        content=path.read_bytes(),
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=86400"},
    )


accessories = APIRouter(
    prefix="/api/accessories", dependencies=[Depends(require_admin)]
)


@accessories.get("")
def list_accessories() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM accessories ORDER BY position, id"
        ).fetchall()
        return [_accessory_view(row) for row in rows]


@accessories.post("")
def create_accessory(payload: AccessoryInput) -> dict:
    with _connect() as conn:
        _validate_accessory(payload)
        rows = conn.execute(
            "SELECT id FROM accessories ORDER BY position, id"
        ).fetchall()
        if payload.position < 1 or payload.position > len(rows) + 1:
            raise HTTPException(status_code=422, detail="位置超出范围")
        conn.execute(
            "UPDATE accessories SET position = position + 1 WHERE position >= ?",
            (payload.position,),
        )
        cursor = conn.execute(
            "INSERT INTO accessories (name, qty, position) VALUES (?, ?, ?)",
            (payload.name.strip(), payload.qty, payload.position),
        )
        row = conn.execute(
            "SELECT * FROM accessories WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
        return _accessory_view(row)


@accessories.put("/{accessory_id}")
def update_accessory(accessory_id: int, payload: AccessoryInput) -> dict:
    with _connect() as conn:
        _validate_accessory(payload)
        row = conn.execute(
            "SELECT * FROM accessories WHERE id = ?", (accessory_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="配件不存在")
        ids = [
            r["id"]
            for r in conn.execute("SELECT id FROM accessories ORDER BY position, id")
        ]
        if payload.position < 1 or payload.position > len(ids):
            raise HTTPException(status_code=422, detail="位置超出范围")
        ids.remove(accessory_id)
        ids.insert(payload.position - 1, accessory_id)
        for index, accessory in enumerate(ids, start=1):
            conn.execute(
                "UPDATE accessories SET position = ? WHERE id = ?",
                (index, accessory),
            )
        conn.execute(
            "UPDATE accessories SET name = ?, qty = ?, position = ? WHERE id = ?",
            (payload.name.strip(), payload.qty, payload.position, accessory_id),
        )
        row = conn.execute(
            "SELECT * FROM accessories WHERE id = ?", (accessory_id,)
        ).fetchone()
        return _accessory_view(row)


@accessories.delete("/{accessory_id}")
def delete_accessory(accessory_id: int) -> dict:
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM accessories WHERE id = ?", (accessory_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="配件不存在")
        conn.execute("DELETE FROM accessories WHERE id = ?", (accessory_id,))
        rows = conn.execute(
            "SELECT id FROM accessories ORDER BY position, id"
        ).fetchall()
        for index, r in enumerate(rows, start=1):
            conn.execute(
                "UPDATE accessories SET position = ? WHERE id = ?", (index, r["id"])
            )
        return {"ok": True}


settings = APIRouter(prefix="/api/settings", dependencies=[Depends(require_admin)])


@settings.get("")
def get_settings() -> dict:
    with _connect() as conn:
        return _read_settings(conn)


@settings.put("")
def update_settings(payload: Settings) -> dict:
    with _connect() as conn:
        rate = _parse_decimal(payload.license_rate, "许可证费率")
        if rate < 0 or rate >= 1:
            raise HTTPException(status_code=422, detail="许可证费率必须在0到1之间")
        conn.execute(
            "UPDATE settings SET company_cn = ?, company_en = ?, brand = ?,"
            " credit_code = ?, description_prefix = ?, license_rate = ?,"
            " default_country_block = ?, currency = ? WHERE id = 1",
            (
                payload.company_cn,
                payload.company_en,
                payload.brand,
                payload.credit_code,
                payload.description_prefix,
                str(rate),
                payload.default_country_block,
                payload.currency,
            ),
        )
        return _read_settings(conn)


router = APIRouter()
router.include_router(products)
router.include_router(accessories)
router.include_router(settings)
router.include_router(pics)
