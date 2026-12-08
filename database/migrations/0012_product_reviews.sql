-- Product Reviews read models: product reviews (api_059), customer return orders (api_027) and
-- Voice of the Customer (api_057).
--
-- 027 and 059 are entity mode. One source entity is one published head in raw.entity_head; the head names
-- the exact page that carries its record, and only that record is read (p.payload #> h.record_path). A head
-- is never re-read from a neighbouring page and historical pages are never unnested wholesale, so a
-- superseded entity cannot reappear and one entity cannot appear twice per scope.
--
-- 057 is snapshot mode. The source publishes a current per product/market snapshot, so rows come from the
-- current published batch only, unnested with ordinality. One snapshot row stays one row and snapshots are
-- never summed or compared across publications.
--
-- Raw pages are read only by these core views, which are owned by admin. yfn_reader gets SELECT on the mart
-- views and on the publication pointer view only. Missing values stay NULL; an empty source string stays an
-- empty string, so null, '' and 0 remain distinguishable downstream.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- One row per published review entity. id is the source entity key; the head identity (source account, scope
-- base, entity key) plus the page location is what makes the row addressable after publication.
CREATE OR REPLACE VIEW core.product_review AS
SELECT p.batch_id,
       p.page_no,
       h.source_account,
       h.scope_base,
       h.entity_key,
       rec.value->>'id'                 AS id,
       rec.value->>'asin'               AS asin,
       rec.value->>'reviewId'           AS review_id,
       rec.value->>'star'               AS star,
       rec.value->>'starFinal'          AS star_final,
       rec.value->>'title'              AS title,
       rec.value->>'content'            AS content,
       rec.value->>'product'            AS product,
       rec.value->>'marketId'           AS market_id,
       rec.value->>'reviewDate'         AS review_date,
       rec.value->>'updateDate'         AS update_date,
       rec.value->>'createTime'         AS create_time,
       rec.value->>'productName'        AS product_name,
       rec.value->>'listingTitle'       AS listing_title,
       rec.value->>'productImgUrl'      AS product_img_url,
       rec.value->>'categoryName'       AS category_name,
       rec.value->>'countryName'        AS country_name,
       rec.value->>'sellingManagerName' AS selling_manager_name,
       rec.value->>'verified'           AS verified,
       rec.value->>'existImage'         AS exist_image,
       rec.value->>'existVideo'         AS exist_video,
       rec.value->>'helpfulNum'         AS helpful_num,
       rec.value->>'state'              AS state,
       rec.value->>'result'             AS result,
       rec.value->>'reviewUrl'          AS review_url,
       rec.value->>'asinUrl'            AS asin_url
FROM raw.entity_head h
JOIN raw.api_059_review_page p ON p.batch_id = h.batch_id AND p.page_no = h.page_no
JOIN raw.collection_batch b ON b.batch_id = h.batch_id AND b.dataset = h.dataset AND b.status = 'published'
CROSS JOIN LATERAL (SELECT p.payload #> h.record_path AS value) rec
WHERE h.dataset = 'api_059';

-- One row per published customer return order entity. reason, listingTitle and customerComments are three
-- distinct source texts: listingTitle is the product listing title and customerComments is the customer's own
-- return comment, so neither is a review title or a description. createTime, purchaseDate, returnDate,
-- updateTime and returnDateTime are separate source values and stay separate columns.
CREATE OR REPLACE VIEW core.product_return_order AS
SELECT p.batch_id,
       p.page_no,
       h.source_account,
       h.scope_base,
       h.entity_key,
       rec.value->>'id'              AS id,
       rec.value->>'sku'             AS sku,
       rec.value->>'spu'             AS spu,
       rec.value->>'asin'            AS asin,
       rec.value->>'msku'            AS msku,
       rec.value->>'fnsku'           AS fnsku,
       rec.value->>'reason'          AS reason,
       rec.value->>'status'          AS status,
       rec.value->>'orderId'         AS order_id,
       rec.value->>'imageUrl'        AS image_url,
       rec.value->>'marketId'        AS market_id,
       NULLIF(rec.value->>'quantity', '')::numeric  AS quantity,
       rec.value->>'createTime'      AS create_time,
       rec.value->>'returnDate'      AS return_date,
       rec.value->>'updateTime'      AS update_time,
       rec.value->>'disposition'     AS disposition,
       rec.value->>'productName'      AS product_name,
       rec.value->>'categoryName'     AS category_name,
       rec.value->>'listingTitle'     AS listing_title,
       rec.value->>'purchaseDate'     AS purchase_date,
       rec.value->>'variationAsin'    AS variation_asin,
       rec.value->>'returnDateTime'   AS return_datetime,
       rec.value->>'customerComments' AS customer_comments
FROM raw.entity_head h
JOIN raw.api_027_returnorder_page p ON p.batch_id = h.batch_id AND p.page_no = h.page_no
JOIN raw.collection_batch b ON b.batch_id = h.batch_id AND b.dataset = h.dataset AND b.status = 'published'
CROSS JOIN LATERAL (SELECT p.payload #> h.record_path AS value) rec
WHERE h.dataset = 'api_027';

-- One row per current published Voice of the Customer snapshot row. The four nested arrays are rebuilt with
-- only their documented entry fields: any other nested key in the source is dropped here rather than passed
-- through, and a missing or non-array source value stays NULL so "not reported" differs from "no entries".
-- pcxHealth keeps the source enum text and ncxRate keeps the source percentage points (ncxCount/orderCount
-- x 100), unscaled and unrecomputed.
CREATE OR REPLACE VIEW core.product_voice_of_customer AS
SELECT p.batch_id,
       p.page_no,
       (r.ordinality)::int AS ordinal,
       cur.source_account,
       cur.scope_key,
       r.value->>'id'             AS id,
       r.value->>'sku'            AS sku,
       r.value->>'asin'           AS asin,
       r.value->>'msku'           AS msku,
       r.value->>'fnsku'          AS fnsku,
       r.value->>'marketId'       AS market_id,
       r.value->>'marketName'     AS market_name,
       r.value->>'imageUrl'       AS image_url,
       r.value->>'itemName'       AS item_name,
       r.value->>'productName'    AS product_name,
       r.value->>'categoryName'   AS category_name,
       r.value->>'pcxHealth'      AS pcx_health,
       NULLIF(r.value->>'ncxRate', '')::numeric AS ncx_rate,
       NULLIF(r.value->>'ncxCount', '')::numeric AS ncx_count,
       NULLIF(r.value->>'orderCount', '')::numeric AS order_count,
       r.value->>'lastUpdate'     AS last_update,
       r.value->>'updateTime'     AS update_time,
       r.value->>'mostCommonReturnReasonBucket' AS most_common_return_reason_bucket,
       NULLIF(r.value->>'mostCommonReturnReasonBucketCount', '')::numeric AS most_common_return_reason_bucket_count,
       NULLIF(r.value->>'mostCommonReturnReasonBucketPercent', '')::numeric AS most_common_return_reason_bucket_percent,
       CASE WHEN jsonb_typeof(r.value->'productReviews') = 'array' THEN COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                           'title', entry.value->>'title',
                           'comment', entry.value->>'comment'))
                FROM jsonb_array_elements(r.value->'productReviews') AS entry(value)), '[]'::jsonb)
       END AS product_reviews,
       CASE WHEN jsonb_typeof(r.value->'returnComments') = 'array' THEN COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                           'memo', entry.value->>'memo',
                           'orderId', entry.value->>'orderId',
                           'returnTime', entry.value->>'returnTime'))
                FROM jsonb_array_elements(r.value->'returnComments') AS entry(value)), '[]'::jsonb)
       END AS return_comments,
       CASE WHEN jsonb_typeof(r.value->'returnSummaries') = 'array' THEN COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                           'comment', entry.value->>'comment',
                           'orderId', entry.value->>'orderId'))
                FROM jsonb_array_elements(r.value->'returnSummaries') AS entry(value)), '[]'::jsonb)
       END AS return_summaries,
       CASE WHEN jsonb_typeof(r.value->'returnReasonBuckets') = 'array' THEN COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                           'returnReason', entry.value->>'returnReason',
                           'count', entry.value->>'count',
                           'percent', entry.value->>'percent'))
                FROM jsonb_array_elements(r.value->'returnReasonBuckets') AS entry(value)), '[]'::jsonb)
       END AS return_reason_buckets
FROM raw.api_057_customervoice_page p
JOIN raw.current_batch cur ON cur.batch_id = p.batch_id
JOIN raw.collection_batch b ON b.batch_id = p.batch_id AND b.dataset = cur.dataset AND b.status = 'published'
CROSS JOIN LATERAL jsonb_array_elements(p.payload #> '{data,rows}') WITH ORDINALITY AS r(value, ordinality)
WHERE cur.dataset = 'api_057'
  AND jsonb_typeof(p.payload #> '{data,rows}') = 'array';

-- Publication pointers for the three datasets of this module. asOf is the publication timestamp of the
-- current published batch, never a source update date. Historical coverage is not asserted here: a pointer
-- says which batch is published now, not how far back the collection goes.
CREATE OR REPLACE VIEW mart.product_review_publications AS
SELECT cur.dataset,
       cur.source_account,
       cur.scope_key,
       cur.batch_id,
       cur.published_at,
       b.page_count,
       b.row_count
FROM raw.current_batch cur
JOIN raw.collection_batch b ON b.batch_id = cur.batch_id AND b.dataset = cur.dataset
WHERE b.status = 'published'
  AND cur.dataset IN ('api_027', 'api_059', 'api_057');

CREATE OR REPLACE VIEW mart.product_reviews AS
SELECT * FROM core.product_review;

CREATE OR REPLACE VIEW mart.product_return_orders AS
SELECT * FROM core.product_return_order;

CREATE OR REPLACE VIEW mart.product_voice_of_customer AS
SELECT * FROM core.product_voice_of_customer;

COMMENT ON VIEW mart.product_review_publications IS
 'Current published batches for api_059, api_027 and api_057; published_at is collection publication time, not a source update date.';
COMMENT ON VIEW mart.product_reviews IS
 'api_059 review entities; one row per published entity head, extracted from that head record only. Partial historical coverage.';
COMMENT ON VIEW mart.product_return_orders IS
 'api_027 return order entities; one row per published entity head. reason, listingTitle and customerComments are distinct source texts.';
COMMENT ON VIEW mart.product_voice_of_customer IS
 'api_057 current snapshot rows; one row per published snapshot row, with the four documented detail arrays reduced to their documented fields.';

GRANT SELECT ON mart.product_review_publications, mart.product_reviews, mart.product_return_orders,
    mart.product_voice_of_customer
    TO yfn_reader;
COMMIT;
