"""Read-only coverage of marketplace review and return text."""

import argparse
from contextlib import contextmanager
from datetime import date, timedelta
from decimal import Decimal
from html import escape, unescape
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parents[2]
EUROPEAN_MARKETS = ("DE", "FR", "IT", "ES", "NL", "BE", "SE", "PL", "IE", "UK")
API_MATURE_DAYS = 60
API_SQL_SOURCE = ROOT / "backend/Modules/VocSourceQueries.cs"


def csharp_raw_literal(text, marker):
    match = re.search(marker + r'\s*"""', text, re.S)
    if match is None:
        raise SystemExit("SQL constant not found in VocSourceQueries.cs")
    start = match.end()
    end = text.index('"""', start)
    inner = text[start:end].replace("\r\n", "\n")
    if inner.startswith("\n"):
        inner = inner[1:]
    lines = inner.split("\n")
    closing = lines[-1]
    if closing.strip() == "":
        indent = closing
        lines = lines[:-1]
    else:
        indent = ""
    return "\n".join(
        line[len(indent):] if indent and line.startswith(indent) else line for line in lines
    )


def api_sql_statements():
    text = API_SQL_SOURCE.read_text(encoding="utf-8-sig")
    ctes = csharp_raw_literal(text, r"const string SourceCtes\s*=\s*")
    texts = ctes + csharp_raw_literal(text, r"const string TextSql\s*=\s*SourceCtes\s*\+\s*")
    coverage = ctes + csharp_raw_literal(text, r"const string CoverageSql\s*=\s*SourceCtes\s*\+\s*")
    breakdown = ctes + csharp_raw_literal(
        text, r"ReadReturnBreakdownsAsync.*?Rows\(db,\s*SourceCtes\s*\+\s*"
    )
    health = csharp_raw_literal(text, r"ReadAmazonHealthAsync.*?Rows\(db,\s*")
    return tuple(
        re.sub(r"@([A-Za-z_][A-Za-z0-9_]*)", r"%(\1)s", sql)
        for sql in (texts, coverage, breakdown, health)
    )
SCOPE = """
WITH markets AS (
    SELECT DISTINCT source_account, market_id FROM mart.shops
    WHERE upper(country_code) = ANY(%(scope_markets)s::text[])
)
"""
REVIEW_HEADS = """
, reviews AS (
    SELECT DISTINCT ON (r.review_id) r.*
    FROM mart.product_reviews r JOIN markets USING (source_account, market_id)
    WHERE nullif(r.review_id, '') IS NOT NULL
    ORDER BY r.review_id, r.batch_id DESC, r.page_no DESC, r.raw_path DESC
)
"""
VARIANT_RETURNS = """
, returns AS (
    SELECT r.* FROM mart.product_return_orders r
    JOIN markets USING (source_account, market_id)
    WHERE r.asin = %(asin)s AND lower(r.sku) = lower(%(sku)s)
)
"""
LISTINGS = ("mart.listings",)
REVIEWS = ("mart.product_reviews",)
RETURNS = ("mart.product_return_orders",)
ITEMS = ("mart.sale_order_items",)
ORDERS = ("mart.sale_orders",)
VOICE = ("mart.product_voice_of_customer",)
ORDER_STATUS_SOURCE = "讨论组/归档/2026-12/出单时间分布-20261211/数据表字段-Flash.md:15"
ORDER_STATUS_NAMES = {
    0: "unpaid", 1: "not shipped", 2: "picking", 3: "shipped", 4: "cancelled",
    5: "preorder", 6: "partially shipped", 7: "no status", 8: "undeliverable",
}
CANCELLED_STATUS = 4


@contextmanager
def connect(root, psycopg, dict_row):
    settings = root / "private"
    try:
        db = json.loads((settings / "postgres.local.json").read_text(encoding="utf-8-sig"))
        ssh = json.loads((settings / "new-server" / "ssh.local.json").read_text(encoding="utf-8-sig"))
        if db["reader_user"] != "yfn_reader":
            raise SystemExit("Local database role must be yfn_reader")
        known_hosts = settings / "new-server" / "known_hosts"
        if not known_hosts.is_file():
            raise SystemExit("Local SSH host key settings are missing")
        host, ssh_port, username = ssh["host"], int(ssh["port"]), ssh["username"]
        database, password = db["database"], db["reader_password"]
    except (OSError, KeyError, ValueError, TypeError):
        raise SystemExit("Local database or SSH settings are missing or invalid") from None

    def msys(path):
        return f"/{path.drive[0].lower()}{path.as_posix()[2:]}"

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    command = [
        "C:/Program Files/Git/usr/bin/ssh.exe", "-N", "-T", "-F", "/dev/null",
        "-o", "StrictHostKeyChecking=yes", "-o", f"UserKnownHostsFile={msys(known_hosts)}",
        "-o", "GlobalKnownHostsFile=/dev/null", "-o", "HostKeyAlgorithms=ssh-ed25519",
        "-o", "KexAlgorithms=curve25519-sha256", "-o", "PreferredAuthentications=password",
        "-o", "PubkeyAuthentication=no", "-o", "KbdInteractiveAuthentication=no",
        "-o", "NumberOfPasswordPrompts=1", "-o", "ConnectTimeout=10",
        "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15",
        "-o", "ServerAliveCountMax=2", "-L", f"127.0.0.1:{port}:127.0.0.1:5432",
        "-p", str(ssh_port), "-l", username, "--", host,
    ]
    env = {
        **os.environ, "SSH_ASKPASS_REQUIRE": "force", "DISPLAY": "yfn-local",
        "SSH_ASKPASS": msys(root / "deploy/local/ssh-askpass.sh"),
    }
    try:
        tunnel = subprocess.Popen(
            command, env=env, cwd=root, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    except OSError:
        raise SystemExit("Local SSH process could not start") from None
    try:
        deadline = time.monotonic() + 15
        while tunnel.poll() is None and time.monotonic() < deadline:
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                    break
            except OSError:
                time.sleep(0.25)
        else:
            raise SystemExit("Local SSH forward did not open")
        with psycopg.connect(
            host="127.0.0.1", port=port, dbname=database, user="yfn_reader",
            password=password, connect_timeout=10, autocommit=True, row_factory=dict_row,
            options="-c default_transaction_read_only=on -c statement_timeout=60000",
        ) as conn:
            state = conn.execute("""
                SELECT current_user AS role,
                       current_setting('default_transaction_read_only') = 'on'
                       AND current_setting('transaction_read_only') = 'on' AS read_only,
                       current_setting('statement_timeout')::interval = interval '60 seconds'
                           AS timeout_set
            """).fetchone()
            if state != {"role": "yfn_reader", "read_only": True, "timeout_set": True}:
                raise SystemExit("Database connection did not prove the required read-only settings")
            yield conn
    finally:
        if tunnel.poll() is None:
            tunnel.terminate()
        tunnel.wait()


def listing_matches(read, params):
    return read(LISTINGS, """
        SELECT DISTINCT l.asin, l.parent_asin, l.sku, l.msku, l.title
        FROM mart.listings l JOIN markets USING (source_account, market_id)
        WHERE lower(l.sku) = ANY(%(sku_inputs)s::text[])
           OR lower(l.msku) = ANY(%(sku_inputs)s::text[])
        ORDER BY l.asin, l.sku, l.parent_asin, l.msku, l.title
    """, params)


def sku_candidates(read, params):
    stem = params["input_sku"].split("_", 1)[0].lower()
    pattern = stem.replace("!", "!!").replace("%", "!%").replace("_", "!_")
    candidate_params = {**params, "stem": stem, "pattern": f"%{pattern}%"}
    sources = (
        (LISTINGS, """
            SELECT s.market, l.asin, l.parent_asin, l.sku, l.msku, l.title
            FROM mart.listings l
            JOIN (
                SELECT DISTINCT source_account, market_id, upper(country_code) AS market
                FROM mart.shops
            ) s USING (source_account, market_id)
        """),
        (REVIEWS, """
            SELECT %(market)s AS market, asin, null::text AS parent_asin,
                   product AS sku, null::text AS msku, listing_title AS title
            FROM mart.product_reviews JOIN markets USING (source_account, market_id)
        """),
        (RETURNS, """
            SELECT %(market)s AS market, asin, variation_asin AS parent_asin,
                   sku, msku, listing_title AS title
            FROM mart.product_return_orders JOIN markets USING (source_account, market_id)
        """),
        (ITEMS, """
            SELECT %(market)s AS market, asin, null::text AS parent_asin,
                   sku, seller_sku AS msku, listing_title AS title
            FROM mart.sale_order_items JOIN markets USING (source_account, market_id)
        """),
    )
    suffix = """
        , matched AS (
            SELECT *, lower(%(input_sku)s) IN (lower(sku), lower(msku)) AS exact
            FROM source_rows
            WHERE lower(%(input_sku)s) IN (lower(sku), lower(msku))
               OR (%(stem)s <> '' AND (
                   lower(sku) LIKE %(pattern)s ESCAPE '!'
                   OR lower(msku) LIKE %(pattern)s ESCAPE '!'
               ))
        )
        SELECT market, asin, parent_asin, sku, msku, max(nullif(title, '')) AS title,
               count(*) AS row_count, exact IS TRUE AS exact
        FROM matched
        GROUP BY market, asin, parent_asin, sku, msku, exact
        ORDER BY exact IS TRUE DESC, (market = %(market)s) DESC NULLS LAST,
                 count(*) DESC, market, asin, parent_asin, sku, msku
        LIMIT 40
    """
    candidates = []
    for objects, query in sources:
        rows = read(objects, suffix, candidate_params, ", source_rows AS (" + query + ")")
        for row in rows or []:
            candidates.append({"source_object": objects[0], **row})
    candidates.sort(key=lambda row: (
        not row["exact"], row["market"] != params["market"], -row["row_count"],
    ))
    return [{key: value for key, value in row.items() if key != "exact"}
            for row in candidates[:40]]


def siblings(read, params):
    return read(LISTINGS, """
        SELECT DISTINCT l.asin, l.sku
        FROM mart.listings l JOIN markets USING (source_account, market_id)
        WHERE l.parent_asin = nullif(%(parent_asin)s, '') AND l.asin IS NOT NULL
          AND l.sku IS NOT NULL AND (l.asin, l.sku) IS DISTINCT FROM (%(asin)s, %(sku)s)
        ORDER BY l.asin, l.sku
    """, params)


def review_metrics(read, params):
    rows = read(REVIEWS, """
        , selected AS (SELECT * FROM reviews WHERE asin = %(asin)s)
        SELECT count(*) AS total,
               count(*) FILTER (WHERE review_day >= current_date - %(days)s) AS last_days,
               count(*) FILTER (WHERE review_day >= current_date - 90) AS last_90_days,
               count(*) FILTER (WHERE content ~ '[^[:space:]]') AS with_text,
               min(review_day) AS first_date, max(review_day) AS last_date,
               count(*) FILTER (WHERE verified = '1')::numeric / nullif(count(*), 0)
                   AS verified_share,
               coalesce((SELECT jsonb_object_agg(value, n) FROM (
                   SELECT coalesce(nullif(star_final, ''), nullif(star, ''), 'unknown') AS value,
                          count(*) AS n FROM selected GROUP BY 1
               ) stars), '{}'::jsonb) AS star_counts
        FROM selected
    """, params, REVIEW_HEADS)
    return rows[0] if rows is not None else None


def review_attribution(read, params):
    rows = read(LISTINGS + REVIEWS, """
        , variants AS MATERIALIZED (
            SELECT DISTINCT asin, parent_asin, lower(sku) AS sku
            FROM mart.listings JOIN markets USING (source_account, market_id)
        ), classified AS (
            SELECT r.product, EXISTS (SELECT 1 FROM variants v WHERE v.asin = r.asin) AS child,
                   EXISTS (SELECT 1 FROM variants v WHERE v.parent_asin = r.asin) AS parent,
                   EXISTS (
                       SELECT 1 FROM variants v WHERE v.asin = r.asin AND v.sku = lower(r.product)
                   ) AS exact_variant,
                   EXISTS (
                       SELECT 1 FROM variants v JOIN variants sibling USING (parent_asin)
                       WHERE v.asin = r.asin AND sibling.sku = lower(r.product)
                   ) AS sibling_variant
            FROM reviews r WHERE %(market_wide)s OR r.asin = %(asin)s
        ), flags AS (
            SELECT child, parent,
                CASE WHEN product IS NULL OR product !~ '[^[:space:]]' THEN 'empty'
                     WHEN (%(market_wide)s AND exact_variant)
                          OR lower(product) = lower(%(sku)s) THEN 'matched_sku'
                     WHEN (%(market_wide)s AND sibling_variant)
                          OR lower(product) = ANY(%(sibling_skus)s::text[]) THEN 'sibling_sku'
                     ELSE 'other' END AS product_kind
            FROM classified
        )
        SELECT count(*) AS total,
               count(*) FILTER (WHERE child) AS asin_in_listings,
               count(*) FILTER (WHERE parent) AS asin_is_parent,
               count(*) FILTER (WHERE child AND parent) AS asin_both,
               count(*) FILTER (WHERE NOT child AND NOT parent) AS asin_neither,
               count(*) FILTER (WHERE product_kind = 'matched_sku') AS product_matched_sku,
               count(*) FILTER (WHERE product_kind = 'sibling_sku') AS product_sibling_sku,
               count(*) FILTER (WHERE product_kind = 'other') AS product_other,
               count(*) FILTER (WHERE product_kind = 'empty') AS product_empty,
               count(*) FILTER (WHERE product_kind <> 'empty')::numeric / nullif(count(*), 0)
                   AS product_fill_rate,
               'not available to the reader account' AS "doneOrderId"
        FROM flags
    """, params, REVIEW_HEADS)
    return rows[0] if rows is not None else None


def return_metrics(read, params):
    rows = read(RETURNS, """
        SELECT count(*) AS rows, coalesce(sum(quantity), 0) AS units,
               count(*) FILTER (WHERE return_day >= current_date - %(days)s) AS last_days,
               count(*) FILTER (WHERE return_day >= current_date - 90) AS last_90_days,
               coalesce(sum(quantity) FILTER (
                   WHERE return_day >= current_date - %(days)s), 0) AS units_last_days,
               coalesce(sum(quantity) FILTER (
                   WHERE return_day >= current_date - 90), 0) AS units_last_90_days,
               count(*) FILTER (WHERE customer_comments ~ '[^[:space:]]') AS with_comment,
               min(return_day) AS first_date, max(return_day) AS last_date,
               count(nullif(id, '')) - count(DISTINCT nullif(id, '')) AS duplicate_id_count,
               coalesce((SELECT jsonb_object_agg(value, n) FROM (
                   SELECT coalesce(nullif(reason, ''), 'unknown') AS value,
                          count(*) AS n FROM returns GROUP BY 1
               ) reasons), '{}'::jsonb) AS reason_counts,
               coalesce((SELECT jsonb_object_agg(value, n) FROM (
                   SELECT coalesce(nullif(status, ''), 'unknown') AS value,
                          count(*) AS n FROM returns GROUP BY 1
               ) statuses), '{}'::jsonb) AS status_counts,
               coalesce((SELECT jsonb_object_agg(value, n) FROM (
                   SELECT coalesce(nullif(disposition, ''), 'unknown') AS value,
                          count(*) AS n FROM returns GROUP BY 1
               ) dispositions), '{}'::jsonb) AS disposition_counts
        FROM returns
    """, params, VARIANT_RETURNS)
    return rows[0] if rows is not None else None


def order_match(read, params):
    rows = read(RETURNS + ITEMS, """
        , return_orders AS (
            SELECT r.source_account, r.market_id, r.order_id, sum(r.quantity) AS units
            FROM mart.product_return_orders r JOIN markets USING (source_account, market_id)
            WHERE %(market_wide)s OR (r.asin = %(asin)s AND lower(r.sku) = lower(%(sku)s))
            GROUP BY r.source_account, r.market_id, r.order_id
        ), matched AS (
            SELECT r.units, EXISTS (
                SELECT 1 FROM mart.sale_order_items i
                WHERE (i.source_account, i.market_id, i.order_id) =
                      (r.source_account, r.market_id, r.order_id)
            ) AS has_order
            FROM return_orders r
        )
        SELECT coalesce(sum(units), 0) AS return_units,
               coalesce(sum(units) FILTER (WHERE has_order), 0) AS matched_return_units,
               coalesce(sum(units) FILTER (WHERE has_order), 0) / nullif(sum(units), 0)
                   AS match_rate
        FROM matched
    """, params)
    return rows[0] if rows is not None else None


def denominator_diagnostics(read, params):
    rows = read(ITEMS, """
        SELECT order_status, count(*) AS item_rows, count(quantity_shipped) AS shipped_present,
               count(quantity_ordered) AS ordered_present, sum(quantity_shipped) AS shipped_units
        FROM mart.sale_order_items JOIN markets USING (source_account, market_id)
        WHERE purchase_day BETWEEN current_date - %(days)s AND current_date
        GROUP BY order_status ORDER BY order_status
    """, params)
    if rows is None:
        return None
    total = sum(row["item_rows"] for row in rows)
    shipped = sum(row["shipped_present"] for row in rows)
    ordered = sum(row["ordered_present"] for row in rows)
    return {
        "order_item_rows": total,
        "quantity_shipped_present": shipped,
        "quantity_shipped_fill_rate": shipped / total if total else None,
        "quantity_ordered_present": ordered,
        "quantity_ordered_fill_rate": ordered / total if total else None,
        "order_status_counts": [
            {"order_status": row["order_status"], "item_rows": row["item_rows"],
             "meaning": ORDER_STATUS_NAMES.get(row["order_status"])}
            for row in rows
        ],
        "status_meaning_source": ORDER_STATUS_SOURCE,
        "denominator_field": "quantity_shipped" if any(
            (row["shipped_units"] or 0) > 0 for row in rows
        ) else "quantity_ordered",
    }


def cohorts(read, params):
    return read(ITEMS + ORDERS + RETURNS, """
        , purchases AS (
            SELECT i.source_account, i.market_id, i.order_id, min(i.purchase_day) AS purchase_day,
                   sum(i.quantity_shipped) AS shipped,
                   sum(i.quantity_ordered) AS ordered_units,
                   sum(CASE WHEN %(denominator_field)s = 'quantity_shipped'
                            THEN i.quantity_shipped ELSE i.quantity_ordered END) AS denominator_units
            FROM mart.sale_order_items i JOIN markets USING (source_account, market_id)
            WHERE i.asin = %(asin)s AND lower(i.sku) = lower(%(sku)s)
              AND i.purchase_day BETWEEN current_date - %(days)s
                                     AND current_date - %(mature_days)s
              AND (%(denominator_field)s = 'quantity_shipped'
                   OR i.order_status IS DISTINCT FROM %(cancelled_status)s)
            GROUP BY i.source_account, i.market_id, i.order_id,
                     CASE WHEN nullif(i.order_id, '') IS NULL THEN i.purchase_day END
        ), order_heads AS (
            SELECT DISTINCT ON (o.source_account, o.market_id, o.order_id)
                   o.source_account, o.market_id, o.order_id, o.fulfillment
            FROM mart.sale_orders o JOIN purchases
              USING (source_account, market_id, order_id)
            ORDER BY o.source_account, o.market_id, o.order_id, o.batch_id DESC, o.entity_key
        ), order_returns AS (
            SELECT date_trunc('month', p.purchase_day)::date AS purchase_month,
                   h.fulfillment, p.shipped, p.ordered_units, p.denominator_units,
                   coalesce(sum(r.quantity) FILTER (
                       WHERE r.return_day BETWEEN p.purchase_day
                                              AND p.purchase_day + %(mature_days)s), 0) AS returned,
                   count(*) FILTER (WHERE r.quantity > p.shipped) AS excess_return_rows,
                   coalesce(sum(r.quantity), 0) > p.shipped AS excess_return_total
            FROM purchases p
            LEFT JOIN order_heads h USING (source_account, market_id, order_id)
            LEFT JOIN returns r
              ON (r.source_account, r.market_id, r.order_id) =
                 (p.source_account, p.market_id, nullif(p.order_id, ''))
            GROUP BY p.source_account, p.market_id, p.order_id, p.purchase_day,
                     h.fulfillment, p.shipped, p.ordered_units, p.denominator_units
        )
        SELECT purchase_month, fulfillment, sum(shipped) AS quantity_shipped,
               sum(ordered_units) AS ordered_units,
               %(denominator_field)s AS denominator_field, sum(denominator_units) AS denominator_units,
               sum(returned) AS returned_within_mature_days,
               sum(returned) / nullif(sum(denominator_units), 0) AS cohort_return_rate,
               CASE WHEN count(shipped) > 0 THEN sum(excess_return_rows) END
                   AS returns_larger_than_shipped,
               CASE WHEN count(shipped) > 0 THEN count(*) FILTER (WHERE excess_return_total) END
                   AS orders_with_excess_returns
        FROM order_returns GROUP BY purchase_month, fulfillment
        ORDER BY purchase_month, fulfillment
    """, params, VARIANT_RETURNS)


def matured_totals(rows, denominator_field):
    if rows is None:
        return None
    denominator = sum(row["denominator_units"] or 0 for row in rows)
    returned = sum(row["returned_within_mature_days"] for row in rows)
    return {
        "denominator_field": denominator_field,
        "matured_ordered_units": sum(row["ordered_units"] or 0 for row in rows),
        "matured_denominator_units": denominator,
        "matured_returned_units": returned,
        "cohort_return_rate": returned / denominator if denominator else None,
        "return_match_key": ["source_account", "market_id", "order_id"],
    }


def voice_snapshot(read, params):
    rows = read(VOICE, """
        SELECT pcx_health AS health, ncx_rate, ncx_count, order_count, last_update,
               most_common_return_reason_bucket
        FROM mart.product_voice_of_customer v JOIN markets USING (source_account, market_id)
        WHERE v.asin = %(asin)s AND lower(v.sku) = lower(%(sku)s)
        ORDER BY v.last_update_day DESC NULLS LAST, nullif(v.last_update, '') DESC NULLS LAST,
                 v.batch_id DESC, v.page_no DESC, v.ordinal DESC
        LIMIT 1
    """, params)
    return rows[0] if rows else None


VARIANTS = """
, variants AS (
    SELECT DISTINCT asin, lower(sku) AS sku
    FROM mart.listings JOIN markets USING (source_account, market_id)
    WHERE nullif(asin, '') IS NOT NULL AND nullif(sku, '') IS NOT NULL
)
"""
BUCKETS = """
SELECT count(*) FILTER (WHERE coalesce(n, 0) = 0) AS "0",
       count(*) FILTER (WHERE n BETWEEN 1 AND 9) AS "1-9",
       count(*) FILTER (WHERE n BETWEEN 10 AND 29) AS "10-29",
       count(*) FILTER (WHERE n BETWEEN 30 AND 49) AS "30-49",
       count(*) FILTER (WHERE n BETWEEN 50 AND 99) AS "50-99",
       count(*) FILTER (WHERE n BETWEEN 100 AND 199) AS "100-199",
       count(*) FILTER (WHERE n >= 200) AS ">=200"
FROM variants LEFT JOIN counts USING (asin, sku)
"""


def marketplace_buckets(read, params):
    reviews = read(LISTINGS + REVIEWS, """
        , counts AS (
            SELECT asin, lower(product) AS sku, count(*) AS n FROM reviews
            WHERE (%(all_dates)s OR review_day >= current_date - %(days)s)
              AND content ~ '[^[:space:]]'
            GROUP BY 1, 2
        )
    """ + BUCKETS, params, REVIEW_HEADS + VARIANTS)
    returns = read(LISTINGS + RETURNS, """
        , counts AS (
            SELECT asin, lower(sku) AS sku, count(*) AS n
            FROM mart.product_return_orders JOIN markets USING (source_account, market_id)
            WHERE (%(all_dates)s OR return_day >= current_date - %(days)s)
              AND customer_comments ~ '[^[:space:]]'
            GROUP BY 1, 2
        )
    """ + BUCKETS, params, VARIANTS)
    return {
        "reviews_with_text_by_variant": reviews[0] if reviews is not None else None,
        "returns_with_comments_by_variant": returns[0] if returns is not None else None,
    }


def top_variants(read, params):
    ranked = read(LISTINGS + REVIEWS + RETURNS, """
        , variants AS (
            SELECT DISTINCT ON (l.asin, lower(l.sku))
                   l.asin, lower(l.sku) AS sku_key, l.parent_asin, l.sku, left(l.title, 60) AS title
            FROM mart.listings l JOIN markets USING (source_account, market_id)
            WHERE nullif(l.asin, '') IS NOT NULL AND nullif(l.sku, '') IS NOT NULL
            ORDER BY l.asin, lower(l.sku), l.published_at DESC NULLS LAST, l.batch_id DESC, l.row_no
        ), review_counts AS (
            SELECT asin, lower(product) AS sku_key, count(*) AS reviews_with_text,
                   count(*) FILTER (
                       WHERE coalesce(nullif(star_final, ''), star) ~ '^[123]([.]0+)?$'
                   ) AS reviews_1_to_3_stars_with_text
            FROM reviews
            WHERE review_day >= current_date - %(days)s AND content ~ '[^[:space:]]'
            GROUP BY 1, 2
        ), return_counts AS (
            SELECT asin, lower(sku) AS sku_key, sum(quantity) AS returned_units,
                   count(*) FILTER (WHERE customer_comments ~ '[^[:space:]]') AS returns_with_comments
            FROM mart.product_return_orders JOIN markets USING (source_account, market_id)
            WHERE return_day >= current_date - %(days)s
            GROUP BY 1, 2
        )
        SELECT v.*, coalesce(reviews_with_text, 0) AS reviews_with_text,
               coalesce(reviews_1_to_3_stars_with_text, 0) AS reviews_1_to_3_stars_with_text,
               coalesce(returned_units, 0) AS returned_units,
               coalesce(returns_with_comments, 0) AS returns_with_comments
        FROM variants v
        LEFT JOIN review_counts rv USING (asin, sku_key)
        LEFT JOIN return_counts rt USING (asin, sku_key)
        ORDER BY coalesce(rv.reviews_with_text, 0) + coalesce(rt.returns_with_comments, 0) DESC,
                 v.asin, v.sku_key
        LIMIT 15
    """, params, REVIEW_HEADS)
    if not ranked:
        return ranked
    shipments = read(ITEMS, """
        SELECT asin, lower(sku) AS sku_key, sum(quantity_shipped) AS shipped_units,
               CASE WHEN %(denominator_field)s = 'quantity_shipped' THEN sum(quantity_shipped)
                    ELSE sum(quantity_ordered) FILTER (
                        WHERE order_status IS DISTINCT FROM %(cancelled_status)s
                    ) END AS denominator_units
        FROM mart.sale_order_items JOIN markets USING (source_account, market_id)
        WHERE purchase_day >= current_date - %(days)s
          AND (asin, lower(sku)) IN (
              SELECT * FROM unnest(%(asins)s::text[], %(sku_keys)s::text[])
          )
        GROUP BY 1, 2
    """, {**params, "asins": [row["asin"] for row in ranked],
          "sku_keys": [row["sku_key"] for row in ranked]})
    quantities = {(row["asin"], row["sku_key"]): row for row in shipments or []}
    for row in ranked:
        key = (row["asin"], row.pop("sku_key"))
        quantity = quantities.get(key, {})
        row["shipped_units"] = quantity.get("shipped_units")
        row["denominator_units"] = quantity.get("denominator_units")
        row["denominator_field"] = params["denominator_field"]
    return ranked


def marketplace_summary(read, params):
    review_date = read(REVIEWS, """
        SELECT min(review_day) AS oldest, max(review_day) AS newest FROM reviews
    """, params, REVIEW_HEADS)
    return_date = read(RETURNS, """
        SELECT min(return_day) AS oldest, max(return_day) AS newest
        FROM mart.product_return_orders JOIN markets USING (source_account, market_id)
    """, params)
    attribution = review_attribution(read, params)
    if attribution is not None:
        attribution["date_scope"] = "all_dates"
    return {
        **marketplace_buckets(read, {**params, "all_dates": False}),
        "all_dates": marketplace_buckets(read, {**params, "all_dates": True}),
        "review_attribution": attribution,
        "return_order_match": order_match(read, params),
        "oldest_review_date": review_date[0]["oldest"] if review_date is not None else None,
        "newest_review_date": review_date[0]["newest"] if review_date is not None else None,
        "oldest_return_date": return_date[0]["oldest"] if return_date is not None else None,
        "newest_return_date": return_date[0]["newest"] if return_date is not None else None,
        "top_variants": top_variants(read, params),
    }


def other_markets(read, params):
    rows = read(LISTINGS, """
        SELECT DISTINCT upper(s.country_code) AS market
        FROM mart.listings l JOIN mart.shops s USING (source_account, market_id)
        WHERE l.asin = %(asin)s AND lower(l.sku) = lower(%(sku)s)
          AND nullif(s.country_code, '') IS NOT NULL AND upper(s.country_code) <> %(market)s
        ORDER BY market
    """, params)
    return [row["market"] for row in rows] if rows is not None else None


COVERAGE_PERIODS = """
, periods(period, start) AS (
    VALUES ('last_days', current_date - %(days)s), ('all_dates', null)
)
"""


def variant_coverage(read, params):
    reviews = read(REVIEWS, """
        , counts AS (
            SELECT period, coalesce(nullif(r.star_final, ''), nullif(r.star, ''), 'unknown') AS star,
                   count(*) AS n, count(*) FILTER (WHERE r.content ~ '[^[:space:]]') AS with_text
            FROM periods p JOIN reviews r
              ON (p.start IS NULL OR r.review_day BETWEEN p.start AND current_date)
            WHERE r.asin = %(asin)s AND lower(r.product) = lower(%(sku)s)
            GROUP BY 1, 2
        )
        SELECT p.period, coalesce(sum(with_text), 0) AS reviews_with_text,
               coalesce(sum(with_text) FILTER (WHERE star ~ '^[123]([.]0+)?$'), 0)
                   AS reviews_1_to_3_stars_with_text,
               coalesce(jsonb_object_agg(star, n) FILTER (WHERE star IS NOT NULL), '{}')
                   AS star_counts
        FROM periods p LEFT JOIN counts USING (period) GROUP BY p.period
    """, params, REVIEW_HEADS + COVERAGE_PERIODS)
    returns = read(RETURNS, """
        , counts AS (
            SELECT period, coalesce(nullif(r.reason, ''), 'unknown') AS reason,
                   count(*) AS n, sum(r.quantity) AS units,
                   count(*) FILTER (WHERE r.customer_comments ~ '[^[:space:]]') AS with_comment
            FROM periods p JOIN returns r
              ON (p.start IS NULL OR r.return_day BETWEEN p.start AND current_date)
            GROUP BY 1, 2
        )
        SELECT p.period, coalesce(sum(units), 0) AS returned_units,
               coalesce(sum(with_comment), 0) AS returns_with_comments,
               coalesce(jsonb_object_agg(reason, n) FILTER (WHERE reason IS NOT NULL), '{}')
                   AS reason_counts
        FROM periods p LEFT JOIN counts USING (period) GROUP BY p.period
    """, params, VARIANT_RETURNS + COVERAGE_PERIODS)
    orders = read(ITEMS, """
        , items AS (
            SELECT purchase_day, quantity_ordered FROM mart.sale_order_items
            JOIN markets USING (source_account, market_id)
            WHERE asin = %(asin)s AND lower(sku) = lower(%(sku)s)
        )
        SELECT period, sum(quantity_ordered) AS ordered_units
        FROM periods p LEFT JOIN items ON p.start IS NULL OR purchase_day BETWEEN p.start AND current_date
        GROUP BY period
    """, params, COVERAGE_PERIODS)
    fields = ("reviews_with_text", "reviews_1_to_3_stars_with_text", "star_counts", "returned_units",
              "returns_with_comments", "reason_counts", "ordered_units")
    coverage = {period: dict.fromkeys(fields) for period in ("last_days", "all_dates")}
    for rows in (reviews, returns, orders):
        for row in rows or []:
            period = row.pop("period")
            coverage[period].update(row)
    return coverage


def sku_summary(read, matches, params):
    results = []
    for match in matches:
        variant = {**params, **match}
        family = siblings(read, variant)
        family_skus = {sibling["sku"].lower() for sibling in family or []}
        if match["sku"]:
            family_skus.add(match["sku"].lower())
        variant["sibling_skus"] = sorted(family_skus - {str(match["sku"]).lower()})
        sibling_stats = None
        if family is not None:
            sibling_stats = []
            for sibling in family:
                sibling_params = {
                    **variant, **sibling,
                    "sibling_skus": sorted(family_skus - {sibling["sku"].lower()}),
                }
                sibling_stats.append({
                    **sibling,
                    "reviews": review_metrics(read, sibling_params),
                    "review_attribution": review_attribution(read, sibling_params),
                })
        markets = other_markets(read, variant)
        combined_params = {
            **variant, "scope_markets": [params["market"], *(markets or [])],
            "denominator_field": "quantity_ordered",
        }
        purchase_cohorts = cohorts(read, variant)
        all_markets = None
        if markets is not None:
            all_markets = {
                **variant_coverage(read, combined_params),
                "matured_cohort": matured_totals(cohorts(read, combined_params), "quantity_ordered"),
            }
        results.append({
            **match,
            "reviews": review_metrics(read, variant),
            "review_attribution": review_attribution(read, variant),
            "siblings": sibling_stats,
            "returns": return_metrics(read, variant),
            "return_order_match": order_match(read, variant),
            "purchase_cohorts": purchase_cohorts,
            "matured_cohort": matured_totals(purchase_cohorts, params["denominator_field"]),
            "voice_of_customer": voice_snapshot(read, variant),
            "same_asin_other_markets": [
                {"market": market, **variant_coverage(read, {**variant, "market": market})}
                for market in markets
            ] if markets is not None else None,
            "all_markets": all_markets,
        })
    return results


PRIVATE_TEXT = re.compile(
    r"(?i)\b[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b"
    r"|\b(?:https?://|www\.)[^\s<>]+"
    r"|\b(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|info|biz|io|shop|online|eu|de|fr|"
    r"es|it|nl|be|pl|se|tr|uk|ie|at|ch|dk|no|fi|pt|cz|ca|us|au|jp|cn|in)"
    r"(?::\d+)?(?:/[^\s<>]*)?(?![\w@-]|\.[a-z0-9])"
    r"|(?<!\d)\d{3}[-\u2010-\u2015 ]?\d{7}[-\u2010-\u2015 ]?\d{7}(?!\d)"
    r"|(?<!\w)(?:\+|00)?(?:\(?\d\)?[ .()/\-\u2010-\u2015]*){6,}\d(?!\w)"
)


def sample_rows(read, params):
    reviews = read(REVIEWS, """
        SELECT review_day AS day, coalesce(nullif(star_final, ''), star) AS label, content AS body
        FROM reviews
        WHERE asin = %(asin)s AND lower(product) = lower(%(sku)s)
          AND content ~ '[^[:space:]]'
        ORDER BY review_day DESC NULLS LAST, review_id
        LIMIT %(review_limit)s
    """, params, REVIEW_HEADS)
    returns = read(RETURNS, """
        SELECT return_day AS day, reason AS label, customer_comments AS body
        FROM returns WHERE customer_comments ~ '[^[:space:]]'
        ORDER BY return_day DESC NULLS LAST, batch_id DESC, page_no DESC, raw_path DESC
        LIMIT %(return_limit)s
    """, params, VARIANT_RETURNS)
    return reviews, returns


def write_samples(read, path, params, markets):
    lines = ["# VOC text samples", ""]
    counts = {"review_texts": 0, "return_comments": 0}
    for market in (params["market"], *(markets or [])):
        reviews, returns = sample_rows(read, {
            **params, "market": market, "review_limit": 60 - (counts["review_texts"] or 0),
            "return_limit": 60 - (counts["return_comments"] or 0),
        })
        if reviews or returns:
            lines.extend([f"## {market}", ""])
        for key, heading, rows in (("review_texts", "Reviews", reviews),
                                   ("return_comments", "Return comments", returns)):
            if rows is None:
                counts[key] = None
                continue
            counts[key] += len(rows)
            if rows:
                lines.extend([f"### {heading}", ""])
            for row in rows:
                label_text = " ".join(unescape(row["label"] or "").split())
                label = escape(PRIVATE_TEXT.sub("[redacted]", label_text))
                body = escape(PRIVATE_TEXT.sub("[redacted]", unescape(row["body"])))
                lines.extend([
                    f"**{market} · {row['day'] or 'Unknown date'} · {label or 'Unknown'}**",
                    "",
                    *(f"> {line}" for line in body.splitlines()),
                    "",
                ])
    with path.open("w", encoding="utf-8", newline="\n") as output:
        output.write("\n".join(lines))
    return {"path": str(path), **counts}


def json_value(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, date):
        return value.isoformat()
    raise TypeError("Unsupported coverage value")


def api_sql_summary(conn, read, args, params):
    market = params["market"]
    matches = listing_matches(read, params)
    variants = {
        (item["asin"], item["sku"]) for item in matches or []
        if item["asin"] and item["sku"]
    }
    if matches is None or len(variants) != 1:
        raise SystemExit(
            f"--api-sql requires exactly one matched ASIN and SKU "
            f"(found {len(variants)} variants across {len(matches or [])} listing matches)"
        )
    asin, sku = variants.pop()
    as_of = date.today()
    to_day = args.to_day or as_of
    from_day = args.from_day or to_day - timedelta(days=364)
    others = []
    if market in EUROPEAN_MARKETS:
        rows = read(LISTINGS, """
            SELECT DISTINCT upper(s.country_code) AS market
            FROM mart.listings l JOIN mart.shops s USING (source_account, market_id)
            WHERE l.asin = %(asin)s AND lower(l.sku) = lower(%(sku)s)
              AND upper(s.country_code) = ANY(%(europe)s::text[])
              AND upper(s.country_code) <> %(market)s
            ORDER BY market
        """, {**params, "asin": asin, "sku": sku, "europe": list(EUROPEAN_MARKETS)})
        others = [row["market"] for row in rows] if rows is not None else []
    markets = [market, *others]
    texts_sql, coverage_sql, breakdown_sql, health_sql = api_sql_statements()
    mature_by = as_of - timedelta(days=API_MATURE_DAYS)

    def query_params(selected_market, market_list):
        return {
            "markets": market_list, "selected_market": selected_market, "asin": asin, "sku": sku,
            "from_day": from_day, "to_day": to_day,
            "mature_by": mature_by, "mature_days": API_MATURE_DAYS,
        }

    def text_counts(query_parameters):
        rows = conn.execute(texts_sql, query_parameters).fetchall()
        review_texts = return_comments = 0
        for row in rows:
            if (not unescape(row["text_title"] or "").strip()
                    and not unescape(row["body"] or "").strip()):
                continue
            if row["source"] == "review":
                review_texts += 1
            else:
                return_comments += 1
        return review_texts, return_comments

    def coverage_counts(query_parameters):
        row = conn.execute(coverage_sql, query_parameters).fetchone()
        return {
            "stars": {str(star): row[f"star_{star}"] for star in range(1, 6)},
            "returned_units": row["returned_units"],
            "ordered_units": row["ordered_units"],
            "matched_units": row["matched_units"],
            "cohort_returned_units": row["cohort_returned_units"],
            "cohort_ordered_units": row["cohort_ordered_units"],
        }

    reasons = {name: {} for name in markets}
    dispositions = {name: {} for name in markets}
    breakdown_rows = conn.execute(breakdown_sql, query_params(market, markets)).fetchall()
    for row in breakdown_rows:
        if row["kind"] == "reason":
            bucket = reasons
        elif row["kind"] == "disposition":
            bucket = dispositions
        else:
            continue
        if row["market"] not in bucket:
            continue
        code = row["code"] if row["code"] is not None else "unknown"
        bucket[row["market"]][code] = row["units"]

    summary = {}
    for name in markets:
        review_texts, return_comments = text_counts(query_params(name, [name]))
        summary[name] = {
            "review_texts": review_texts, "return_comments": return_comments,
            **coverage_counts(query_params(market, [name])),
            "reason_units": reasons[name], "disposition_units": dispositions[name],
        }
    if len(markets) > 1:
        review_texts, return_comments = text_counts(query_params(market, markets))
        summary["EU"] = {
            "review_texts": review_texts, "return_comments": return_comments,
            **coverage_counts(query_params(market, markets)),
            "reason_units": {
                code: sum(reasons[name].get(code) or 0 for name in markets)
                for code in sorted({code for name in markets for code in reasons[name]})
            },
            "disposition_units": {
                code: sum(dispositions[name].get(code) or 0 for name in markets)
                for code in sorted({code for name in markets for code in dispositions[name]})
            },
        }
    health_rows = conn.execute(health_sql, {"asin": asin, "sku": sku, "market": market}).fetchall()
    shops = conn.execute("""
        SELECT country_code, count(*) AS row_count FROM mart.shops
        GROUP BY country_code ORDER BY country_code
    """).fetchall()
    return {
        "market": market, "sku": sku, "asin": asin, "from_day": from_day, "to_day": to_day,
        "mature_by": mature_by, "markets": markets, "coverage": summary,
        "amazon_health": health_rows[0] if health_rows else None,
        "shops_country_codes": shops,
    }


def run(conn, args):
    permissions = conn.execute("""
        SELECT name, has_schema_privilege('mart', 'USAGE') AND
                     has_table_privilege(to_regclass(name), 'SELECT') AS readable
        FROM unnest(%s::text[]) AS names(name)
    """, (["mart.shops", *LISTINGS, *REVIEWS, *RETURNS, *ITEMS, *ORDERS, *VOICE],)).fetchall()
    unreadable = {row["name"] for row in permissions if not row["readable"]}
    unavailable = set()

    def read(objects, query, params, ctes=""):
        blocked = unreadable.intersection(("mart.shops", *objects))
        if blocked:
            unavailable.update(blocked)
            return None
        scoped = {"scope_markets": [params["market"]], **params}
        return conn.execute(SCOPE + ctes + query, scoped).fetchall()

    input_sku = args.sku.lower() if args.sku is not None else None
    sku_inputs = [input_sku, "sku" + input_sku] if input_sku is not None else []
    params = {
        "market": args.market.upper(), "input_sku": args.sku, "days": args.days,
        "mature_days": args.mature_days, "market_wide": args.sku is None, "asin": None,
        "sku": None, "sibling_skus": [], "sku_inputs": sku_inputs,
        "cancelled_status": CANCELLED_STATUS,
    }
    if args.api_sql:
        return api_sql_summary(conn, read, args, params)

    diagnosis = denominator_diagnostics(read, params)
    params["denominator_field"] = diagnosis["denominator_field"] if diagnosis is not None else None
    if args.sku is None:
        result = marketplace_summary(read, params)
    else:
        matches = listing_matches(read, params)
        if matches == []:
            result = {"matches": [], "candidates": sku_candidates(read, params)}
        else:
            summaries = sku_summary(read, matches, params) if matches is not None else None
            result = {"matches": summaries}
            if args.samples:
                variants = {
                    (match["asin"], match["sku"]) for match in matches or []
                    if match["asin"] and match["sku"]
                }
                if matches is not None and len(variants) != 1:
                    raise SystemExit(
                        f"Samples require exactly one matched ASIN and SKU "
                        f"(found {len(variants)} variants across {len(matches)} listing matches)"
                    )
                if variants:
                    asin, sku = variants.pop()
                    variant = {**params, "asin": asin, "sku": sku}
                    coverage = summaries[0]["same_asin_other_markets"]
                    markets = [row["market"] for row in coverage] if coverage is not None else None
                    result.update(write_samples(read, args.samples, variant, markets))
                else:
                    result.update(path=None, review_texts=None, return_comments=None)
    return {"market": params["market"], "days": args.days, "mature_days": args.mature_days,
            "denominator_field": params["denominator_field"], "denominator_diagnostics": diagnosis,
            **result, "unreadable_objects": sorted(unavailable)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--market", required=True)
    parser.add_argument("--sku")
    parser.add_argument("--days", type=int, default=365)
    parser.add_argument("--mature-days", type=int, default=60)
    parser.add_argument("--samples", type=Path)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--api-sql", action="store_true")
    parser.add_argument("--from", dest="from_day", type=date.fromisoformat)
    parser.add_argument("--to", dest="to_day", type=date.fromisoformat)
    args = parser.parse_args()
    if args.samples and args.sku is None:
        parser.error("--samples requires --sku")
    if args.api_sql and args.sku is None:
        parser.error("--api-sql requires --sku")

    try:
        import psycopg
        from psycopg.rows import dict_row
    except ImportError:
        raise SystemExit("Existing psycopg dependency is unavailable") from None
    try:
        with connect(args.root.resolve(), psycopg, dict_row) as conn:
            result = run(conn, args)
    except psycopg.Error as error:
        state = error.sqlstate or "unavailable"
        raise SystemExit(f"Database operation failed ({type(error).__name__}, SQLSTATE {state})") from None
    except OSError:
        raise SystemExit("Local sample file operation failed") from None
    print(json.dumps(result, default=json_value, separators=(",", ":"), ensure_ascii=True))


if __name__ == "__main__":
    main()
