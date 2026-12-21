import os
import sqlite3
from decimal import Decimal
from pathlib import Path

sqlite3.register_adapter(Decimal, lambda value: str(value))

DB_FILENAME = "hozelock.sqlite3"
PICS_DIRNAME = "pics"

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    company_cn TEXT NOT NULL,
    company_en TEXT NOT NULL,
    brand TEXT NOT NULL,
    credit_code TEXT NOT NULL,
    description_prefix TEXT NOT NULL,
    license_rate TEXT NOT NULL,
    default_country_block TEXT NOT NULL,
    currency TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    size_ft INTEGER NOT NULL,
    carton_qty INTEGER NOT NULL,
    purchase_rmb TEXT NOT NULL,
    purchase_usd TEXT NOT NULL,
    pic_filename TEXT,
    manual_license_fee_usd TEXT
);

CREATE TABLE IF NOT EXISTS accessories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    qty INTEGER NOT NULL,
    position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS product_accessories (
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    accessory_id INTEGER NOT NULL REFERENCES accessories(id) ON DELETE CASCADE,
    pic_filename TEXT,
    PRIMARY KEY (product_id, accessory_id)
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    po_no TEXT NOT NULL UNIQUE,
    date TEXT NOT NULL,
    batch INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL,
    jijia_purchase_plan_no TEXT
);
"""


def data_dir() -> Path:
    return Path(os.environ["HOZELOCK_DATA_DIR"])


def pics_dir() -> Path:
    return data_dir() / PICS_DIRNAME


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(data_dir() / DB_FILENAME)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    data_dir().mkdir(parents=True, exist_ok=True)
    pics_dir().mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.executescript(SCHEMA)
        columns = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(product_accessories)")
        }
        if "pic_filename" not in columns:
            conn.execute(
                "ALTER TABLE product_accessories ADD COLUMN pic_filename TEXT"
            )
        product_columns = {
            row["name"] for row in conn.execute("PRAGMA table_info(products)")
        }
        if "manual_license_fee_usd" not in product_columns:
            conn.execute(
                "ALTER TABLE products ADD COLUMN manual_license_fee_usd TEXT"
            )
        conn.execute(
            "INSERT OR IGNORE INTO settings (id, company_cn, company_en, brand, credit_code,"
            " description_prefix, license_rate, default_country_block, currency)"
            " VALUES (1, '', '', '', '', '', '', '', '')"
        )
        conn.commit()
    finally:
        conn.close()
