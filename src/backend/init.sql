CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL,
  duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
  distance_m DOUBLE PRECISION NOT NULL CHECK (distance_m >= 0),
  points JSONB NOT NULL DEFAULT '[]'::jsonb,
  race_results JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS runs_user_id_created_at_idx
  ON runs (user_id, created_at DESC);

-- Client-generated id so the app can retry an upload (offline queue) without
-- creating duplicates. Idempotent so this file can be re-applied with db:migrate.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS client_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS runs_user_id_client_id_idx
  ON runs (user_id, client_id);

-- Races created by players from a recorded track. Private: only visible to
-- their creator for now.
--   points:      cleaned track [{lat, lng, t}] (t = creator's time, used as ghost)
--   checkpoints: [{lat, lng, t}], first = start, last = mandatory finish
CREATE TABLE IF NOT EXISTS courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  points JSONB NOT NULL,
  checkpoints JSONB NOT NULL,
  distance_m DOUBLE PRECISION NOT NULL CHECK (distance_m >= 0),
  duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS courses_user_id_created_at_idx
  ON courses (user_id, created_at DESC);

-- Course a run was raced on (null for free runs / course recordings).
ALTER TABLE runs ADD COLUMN IF NOT EXISTS course_id UUID REFERENCES courses(id) ON DELETE SET NULL;
