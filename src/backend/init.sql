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

-- Usernames are unique (case-insensitive) so players can find each other.
-- Duplicates created before this rule get a suffix from their id.
-- text_pattern_ops also serves the prefix search (LIKE 'abc%').
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'users_username_lower_idx') THEN
    UPDATE users u SET username = left(u.username, 45) || '_' || left(u.id::text, 4)
    WHERE EXISTS (
      SELECT 1 FROM users o
      WHERE lower(o.username) = lower(u.username) AND o.created_at < u.created_at
    );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx
  ON users (lower(username) text_pattern_ops);

-- Friends. One row per pair of players, whatever the direction:
--   pending:  requester asked, addressee has not answered yet
--   accepted: friends (both directions)
-- Declining, cancelling or removing a friend deletes the row.
CREATE TABLE IF NOT EXISTS friendships (
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
  ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE INDEX IF NOT EXISTS friendships_addressee_id_idx
  ON friendships (addressee_id);

-- Friend code: short id players share to add each other (e.g. K7PQ2MXA,
-- shown as K7PQ-2MXA). Upper-case letters and digits without the look-alikes
-- 0/O and 1/I: 32 symbols, so a random byte % 32 stays uniform.
CREATE OR REPLACE FUNCTION gen_friend_code() RETURNS TEXT AS $$
  SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b, i) % 32 + 1, 1), '')
  FROM gen_random_bytes(8) b, generate_series(0, 7) i
$$ LANGUAGE sql VOLATILE;

ALTER TABLE users ADD COLUMN IF NOT EXISTS friend_code TEXT;
UPDATE users SET friend_code = gen_friend_code() WHERE friend_code IS NULL;
ALTER TABLE users ALTER COLUMN friend_code SET DEFAULT gen_friend_code();
ALTER TABLE users ALTER COLUMN friend_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_friend_code_idx ON users (friend_code);

-- Leaderboards: best times per course
CREATE INDEX IF NOT EXISTS runs_course_id_duration_ms_idx
  ON runs (course_id, duration_ms) WHERE course_id IS NOT NULL;

-- Notifications (e.g. "a friend beat your ghost") are computed from the runs;
-- the ones created after this date are unread.
ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
