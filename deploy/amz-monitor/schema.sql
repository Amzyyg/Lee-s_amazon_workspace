-- Dedicated amz_monitor database only. Original column names/types preserved.
BEGIN;
SET LOCAL ROLE amz_owner;
CREATE TABLE "baselines" (
  "site" TEXT NOT NULL,
  "seller" TEXT NOT NULL,
  "baseline_date" TEXT NOT NULL,
  PRIMARY KEY ("site", "seller")
);

CREATE TABLE "commands" (
  "id" TEXT,
  "run_id" TEXT NOT NULL,
  "worker" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "page_number" BIGINT NOT NULL,
  "asin" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "lease_expires" TEXT NOT NULL,
  "result" TEXT NOT NULL DEFAULT '',
  "finished_at" TEXT,
  PRIMARY KEY ("id")
);

CREATE TABLE "daily_stats" (
  "stat_date" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "runs" BIGINT NOT NULL DEFAULT 0,
  "completed" BIGINT NOT NULL DEFAULT 0,
  "paused" BIGINT NOT NULL DEFAULT 0,
  "failed" BIGINT NOT NULL DEFAULT 0,
  "avg_wall_seconds" DOUBLE PRECISION,
  "avg_work_seconds" DOUBLE PRECISION,
  "avg_steps" DOUBLE PRECISION,
  "errors_json" TEXT NOT NULL DEFAULT '[]',
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("stat_date", "target_type")
);

CREATE TABLE "details" (
  "run_id" TEXT NOT NULL,
  "asin" TEXT NOT NULL,
  "is_seed" BIGINT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "raw_path" TEXT NOT NULL DEFAULT '',
  "variant_count" BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY ("run_id", "asin")
);

CREATE TABLE "environment_observations" (
  "site" TEXT,
  "observation_json" TEXT NOT NULL,
  "confirmed" BIGINT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE "keyword_observations" (
  "run_id" TEXT NOT NULL,
  "target_asin" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "organic_rank" BIGINT,
  "page_number" BIGINT,
  "page_position" BIGINT,
  "ad_positions_json" TEXT NOT NULL,
  "matched_asin" TEXT NOT NULL,
  "environment_json" TEXT NOT NULL,
  "coverage_json" TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY ("run_id", "target_asin")
);

CREATE TABLE "meta" (
  "key" TEXT,
  "value" TEXT NOT NULL
);

CREATE TABLE "monitor_targets" (
  "id" TEXT,
  "target_type" TEXT NOT NULL,
  "site" TEXT NOT NULL,
  "seller_id" TEXT NOT NULL DEFAULT '',
  "asin" TEXT NOT NULL DEFAULT '',
  "keyword" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "enabled" BIGINT NOT NULL,
  "settings_json" TEXT NOT NULL,
  "revision" BIGINT NOT NULL DEFAULT 1,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "deleted_at" TEXT,
  PRIMARY KEY ("id")
);

CREATE TABLE "observed" (
  "site" TEXT NOT NULL,
  "seller" TEXT NOT NULL,
  "asin" TEXT NOT NULL,
  "first_date" TEXT NOT NULL,
  PRIMARY KEY ("site", "seller", "asin")
);

CREATE TABLE "pages" (
  "run_id" TEXT NOT NULL,
  "page_number" BIGINT NOT NULL,
  "url" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "raw_path" TEXT NOT NULL,
  "command_id" TEXT NOT NULL,
  "captured_at" TEXT NOT NULL,
  PRIMARY KEY ("run_id", "page_number")
);

CREATE TABLE "products" (
  "run_id" TEXT NOT NULL,
  "asin" TEXT NOT NULL,
  "data" TEXT NOT NULL,
  "is_listing" BIGINT NOT NULL,
  PRIMARY KEY ("run_id", "asin")
);

CREATE TABLE "published" (
  "shop_id" TEXT,
  "run_id" TEXT NOT NULL,
  "run_date" TEXT NOT NULL
);

CREATE TABLE "run_pacing_changes" (
  "id" TEXT,
  "run_id" TEXT NOT NULL,
  "changed_at" TEXT NOT NULL,
  "old_json" TEXT NOT NULL,
  "new_json" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "runs" (
  "id" TEXT,
  "shop_id" TEXT NOT NULL,
  "seller" TEXT NOT NULL,
  "site" TEXT NOT NULL,
  "run_date" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "phase" TEXT NOT NULL DEFAULT 'listing',
  "page_number" BIGINT NOT NULL DEFAULT 1,
  "next_url" TEXT NOT NULL,
  "not_before" TEXT NOT NULL,
  "config" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "listing_complete" BIGINT NOT NULL DEFAULT 0,
  "variant_status" TEXT NOT NULL DEFAULT 'pending',
  "error" TEXT NOT NULL DEFAULT '',
  "target_type" TEXT NOT NULL DEFAULT 'shop',
  "target_key" TEXT NOT NULL,
  "target_asin" TEXT NOT NULL DEFAULT '',
  "run_scope" TEXT NOT NULL DEFAULT 'daily',
  "batch_id" TEXT NOT NULL DEFAULT '',
  "request_reason" TEXT NOT NULL DEFAULT '',
  "slot" TEXT NOT NULL DEFAULT '',
  PRIMARY KEY ("id")
);

CREATE TABLE "search_pages" (
  "run_id" TEXT NOT NULL,
  "page_number" BIGINT NOT NULL,
  "source_url" TEXT NOT NULL,
  "captured_at" TEXT NOT NULL,
  "organic_count" BIGINT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "environment_json" TEXT NOT NULL,
  "complete" BIGINT NOT NULL,
  PRIMARY KEY ("run_id", "page_number")
);

CREATE TABLE "search_results" (
  "run_id" TEXT NOT NULL,
  "page_number" BIGINT NOT NULL,
  "position" BIGINT NOT NULL,
  "asin" TEXT NOT NULL,
  "placement" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "organic_position" BIGINT,
  "data" TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY ("run_id", "page_number", "position")
);

CREATE TABLE "settings" (
  "key" TEXT,
  "value" TEXT NOT NULL,
  "revision" BIGINT NOT NULL DEFAULT 1,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE "variants" (
  "run_id" TEXT NOT NULL,
  "asin" TEXT NOT NULL,
  "source_asin" TEXT NOT NULL,
  "parent_asin" TEXT NOT NULL,
  "source_url" TEXT NOT NULL,
  "evidence" TEXT NOT NULL,
  PRIMARY KEY ("run_id", "asin", "source_asin", "evidence")
);

CREATE TABLE "worker_health_details" (
  "worker_id" TEXT,
  "details_json" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE "workers" (
  "id" TEXT,
  "last_seen" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "settings" ADD PRIMARY KEY ("key");
ALTER TABLE "meta" ADD PRIMARY KEY ("key");
ALTER TABLE "published" ADD PRIMARY KEY ("shop_id");
ALTER TABLE "environment_observations" ADD PRIMARY KEY ("site");
ALTER TABLE "worker_health_details" ADD PRIMARY KEY ("worker_id");

CREATE INDEX command_runs ON commands(run_id,status)
;
CREATE UNIQUE INDEX target_shop_identity ON monitor_targets(site,seller_id)
 WHERE target_type='shop' AND deleted_at IS NULL
;
CREATE UNIQUE INDEX target_asin_identity ON monitor_targets(site,asin)
 WHERE target_type='asin' AND deleted_at IS NULL
;
CREATE UNIQUE INDEX target_keyword_identity ON monitor_targets(site,keyword)
 WHERE target_type='keyword' AND deleted_at IS NULL
;
CREATE INDEX target_kind_live ON monitor_targets(target_type,deleted_at,id)
;
CREATE INDEX products_asin ON products(asin,run_id)
;
CREATE INDEX search_page_hash ON search_pages(run_id,fingerprint)
;
CREATE INDEX search_result_asin ON search_results(run_id,asin,page_number,position)
;
CREATE INDEX pacing_changes_run ON run_pacing_changes(run_id,changed_at)
;
CREATE INDEX runs_target_date ON runs(shop_id,run_date DESC,created_at DESC)
;
CREATE INDEX runs_identity_date ON runs(target_key,run_date DESC)
;
CREATE INDEX runs_next_eligible ON runs(state,not_before)
;
CREATE UNIQUE INDEX runs_manual_batch ON runs(batch_id,target_key)
 WHERE run_scope='manual' AND batch_id<>''
;
CREATE INDEX command_leases ON commands(run_id,kind) WHERE status='leased'
;
CREATE UNIQUE INDEX runs_daily_identity ON runs(target_key,run_date,slot) WHERE run_scope='daily'
;
CREATE UNIQUE INDEX runs_daily_shop ON runs(shop_id,run_date,slot) WHERE run_scope='daily';
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO amz_runner,amz_web,amz_config;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO amz_runner,amz_web,amz_config;
GRANT INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO amz_runner;
REVOKE INSERT,UPDATE ON settings,monitor_targets FROM amz_runner;
GRANT INSERT,UPDATE ON settings,monitor_targets TO amz_config;
COMMIT;
