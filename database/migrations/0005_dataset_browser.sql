-- Controlled read-only dataset browser. Reader gets functions/views, not direct raw access.
BEGIN;
CREATE VIEW mart.dataset_catalog AS
 SELECT 'raw.'||i.raw_table_name AS dataset_id,i.interface_name AS display_name,'raw'::text AS layer,
        i.endpoint AS description,i.raw_table_name::text AS table_name,'batch_id,page_no'::text AS ordering,
        false AS protected
 FROM raw.interface_catalog i
 WHERE i.interface_code NOT IN ('025','031','032','036','060','062','067','069','076','077','080','082','084','087','089','091','096','100','105','110','111','112','113','124','127','131','134','136','139','140','141','154','155','161')
 UNION ALL
 SELECT 'core.'||x.name,x.label,'core',x.label,x.name,x.ordering,false
 FROM (VALUES ('shop','Published shop standard records','batch_id,row_no'),('listing','Published listing standard records','batch_id,row_no'),
 ('reporting_ad_daily','Normalized advertising facts','batch_id,page_no,row_no'),('reporting_sales_daily','Normalized sales facts','batch_id,page_no,row_no')) x(name,label,ordering)
 UNION ALL
 SELECT 'mart.'||x.name,x.label,'mart',x.label,x.name,x.ordering,false
 FROM (VALUES ('shops','Current shops','source_account,market_id'),('listings','Current listings','source_account,market_id,listing_id'),
 ('reporting_ad_daily','Current advertising facts','batch_id,page_no,row_no'),('reporting_sales_daily','Current sales facts','batch_id,page_no,row_no'),
 ('reporting_coverage','Current published coverage','batch_id')) x(name,label,ordering);

CREATE FUNCTION mart.dataset_fields(requested text)
RETURNS TABLE(field_name text,data_type text,explanation text,nullable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.attname::text,pg_catalog.format_type(a.atttypid,a.atttypmod),pg_catalog.col_description(c.oid,a.attnum),NOT a.attnotnull
 FROM mart.dataset_catalog d JOIN pg_catalog.pg_namespace n ON n.nspname=d.layer
 JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=d.table_name
 JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 WHERE d.dataset_id=requested ORDER BY a.attnum;
$$;
CREATE FUNCTION mart.dataset_preview(requested text,page_number integer,page_size integer)
RETURNS TABLE(record jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d record; query_sql text;
BEGIN
 IF page_number<1 OR page_number>100000 OR page_size<1 OR page_size>200 THEN RAISE EXCEPTION 'Invalid pagination'; END IF;
 SELECT * INTO d FROM mart.dataset_catalog WHERE dataset_id=requested;
 IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not allowlisted'; END IF;
 IF d.layer='raw' THEN
  query_sql:=format('SELECT to_jsonb(t) FROM raw.%I t JOIN raw.current_batch p ON p.batch_id=t.batch_id ORDER BY t.batch_id,t.page_no LIMIT $1 OFFSET $2',d.table_name);
 ELSIF d.layer='core' AND d.table_name IN ('shop','listing') THEN
  query_sql:=format('SELECT to_jsonb(t) FROM core.%I t JOIN core.published_batch p ON p.batch_id=t.batch_id ORDER BY t.batch_id,t.row_no LIMIT $1 OFFSET $2',d.table_name);
 ELSIF d.layer='core' THEN
  query_sql:=format('SELECT to_jsonb(t) FROM core.%I t JOIN raw.current_batch p ON p.batch_id=t.batch_id JOIN core.reporting_batch b ON b.batch_id=t.batch_id ORDER BY t.batch_id,t.page_no,t.row_no LIMIT $1 OFFSET $2',d.table_name);
 ELSE
  -- ordering comes only from the hard-coded catalog above, never client text.
  query_sql:=format('SELECT to_jsonb(t) FROM mart.%I t ORDER BY %s LIMIT $1 OFFSET $2',d.table_name,d.ordering);
 END IF;
 RETURN QUERY EXECUTE query_sql USING page_size,(page_number-1)::bigint*page_size;
END $$;
REVOKE ALL ON FUNCTION mart.dataset_fields(text),mart.dataset_preview(text,integer,integer) FROM PUBLIC;
GRANT SELECT ON mart.dataset_catalog TO yfn_reader;
GRANT EXECUTE ON FUNCTION mart.dataset_fields(text),mart.dataset_preview(text,integer,integer) TO yfn_reader;
COMMIT;
