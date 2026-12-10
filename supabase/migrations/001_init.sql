-- Migration 001: Initial Schema for internradar

-- Sites table
CREATE TABLE IF NOT EXISTS sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Snapshots table (stores only the latest snapshot per site)
CREATE TABLE IF NOT EXISTS snapshots (
  site_id UUID PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  text TEXT NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Postings table (deduplicated per site_id + dedupe_key)
CREATE TABLE IF NOT EXISTS postings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  deadline_text TEXT,
  apply_url TEXT,
  dedupe_key TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notified_at TIMESTAMPTZ,
  CONSTRAINT unique_site_dedupe UNIQUE (site_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_postings_first_seen_at ON postings (first_seen_at DESC);

-- Run log table
CREATE TABLE IF NOT EXISTS run_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id UUID REFERENCES sites(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL,
  error_code TEXT,
  message TEXT
);

-- NOTE ON SECURITY:
-- Row Level Security (RLS) is intentionally enabled on all tables with NO public policies.
-- All database access must be performed by server code using SUPABASE_SERVICE_ROLE_KEY.
ALTER TABLE sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE run_log ENABLE ROW LEVEL SECURITY;
