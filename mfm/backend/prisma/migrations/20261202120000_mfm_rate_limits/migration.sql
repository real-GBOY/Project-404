-- MFM rate limiting: a shared fixed-window counter store, so limits hold across every process or
-- Workers isolate (never in-memory counters). Additive migration; nothing existing changes.
--
-- Keys are SHA-256 hashes of "<scope>:<subject>" (e.g. login by email), so no email address or IP
-- is stored in plain text. Rows are short-lived; the scheduler prunes old windows.
--
-- Not tenant data: accessed only as auric_system (BYPASSRLS). RLS is enabled and FORCEd with NO
-- policy, so the request role auric_app can neither read nor write it.

CREATE TABLE "mfm_rate_limits" (
  "key"           TEXT NOT NULL,
  "window_start"  TIMESTAMPTZ(6) NOT NULL,
  "count"         INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "mfm_rate_limits_pkey" PRIMARY KEY ("key"),
  CONSTRAINT "mfm_rate_limits_key_check" CHECK ("key" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "mfm_rate_limits_count_check" CHECK ("count" >= 0)
);
CREATE INDEX "mfm_rate_limits_window_idx" ON "mfm_rate_limits" ("window_start");

ALTER TABLE "mfm_rate_limits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mfm_rate_limits" FORCE ROW LEVEL SECURITY;
