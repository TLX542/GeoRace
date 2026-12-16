const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { createToken, requireAuth } = require('./auth');
const { corsOrigin, port } = require('./config');
const { query } = require('./db');

const app = express();

app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '2mb' }));

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    friendCode: user.friend_code,
    createdAt: user.created_at,
  };
}

const RUN_COLUMNS = 'id, client_id, course_id, started_at, duration_ms, distance_m, points, race_results, created_at';
const COURSE_COLUMNS = `id, user_id, (SELECT username FROM users WHERE users.id = courses.user_id) AS creator_name,
  name, points, checkpoints, distance_m, duration_ms, created_at`;

// SQL condition: players $a and $b are friends (accepted request).
const areFriends = (a, b) => `EXISTS (
  SELECT 1 FROM friendships
  WHERE status = 'accepted'
    AND ((requester_id = ${a} AND addressee_id = ${b}) OR (requester_id = ${b} AND addressee_id = ${a})))`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FRIEND_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

// "k7pq-2mxa", "#K7PQ 2MXA" -> "K7PQ2MXA"; null when it is not a friend code.
function normalizeFriendCode(value) {
  const code = typeof value === 'string' ? value.toUpperCase().replace(/[\s#-]/g, '') : '';
  return FRIEND_CODE_RE.test(code) ? code : null;
}

// Faster than this on average over the course = not a real race (the dev
// joystick goes up to 60 km/h). Measured on the course distance, which the
// app cannot change.
const MAX_RACE_SPEED_KMH = 65;

// SQL condition on runs `r`: a race that counts in the leaderboards, i.e.
// finished (race results saved), not lost, not flagged "non validée", and not
// faster than MAX_RACE_SPEED_KMH. Otherwise trusts the app for now: the
// server-side check of the track comes with the anti-cheat.
// (race_results is the JSON null, not SQL NULL, when the app sent none.)
// m/ms * 3600 = km/h
const VALID_RACE = `jsonb_typeof(r.race_results) = 'object'
  AND COALESCE((r.race_results->>'lost')::boolean, false) = false
  AND COALESCE((r.race_results->'offRoute'->>'valid')::boolean, true) = true
  AND r.duration_ms > 0
  AND (SELECT distance_m FROM courses WHERE courses.id = r.course_id) / r.duration_ms * 3600 <= ${MAX_RACE_SPEED_KMH}`;

function publicRun(run) {
  return {
    id: run.id,
    clientId: run.client_id,
    courseId: run.course_id,
    startedAt: run.started_at,
    durationMs: run.duration_ms,
    distanceM: run.distance_m,
    points: run.points,
    raceResults: run.race_results,
    createdAt: run.created_at,
  };
}

function publicCourse(course) {
  return {
    id: course.id,
    creatorId: course.user_id,
    creatorName: course.creator_name,
    name: course.name,
    points: course.points,
    checkpoints: course.checkpoints,
    distanceM: course.distance_m,
    durationMs: course.duration_ms,
    createdAt: course.created_at,
  };
}

// Another player as seen by the logged-in user (never exposes the email).
// since = when the friendship was accepted, or when the request was sent.
function publicFriend(row) {
  return {
    id: row.id,
    username: row.username,
    since: row.accepted_at || row.created_at,
  };
}

function isLatLng(p) {
  return (
    p !== null &&
    typeof p === 'object' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  );
}

function validateCourse(body) {
  body = body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const { points, checkpoints } = body;
  const distanceM = Number(body.distanceM);
  const durationMs = Number(body.durationMs);

  if (!name || name.length > 60) {
    return { error: 'name is required and must be at most 60 characters' };
  }
  if (!Array.isArray(points) || points.length < 2 || points.length > 10000 || !points.every(isLatLng)) {
    return { error: 'points must be an array of 2 to 10000 {lat, lng} items' };
  }
  // At least a start and a finish
  if (!Array.isArray(checkpoints) || checkpoints.length < 2 || checkpoints.length > 50 || !checkpoints.every(isLatLng)) {
    return { error: 'checkpoints must be an array of 2 to 50 {lat, lng} items (start ... finish)' };
  }
  if (!Number.isFinite(distanceM) || distanceM < 0) {
    return { error: 'distanceM must be a non-negative number' };
  }
  if (!Number.isFinite(durationMs) || durationMs < 0 || !Number.isInteger(durationMs)) {
    return { error: 'durationMs must be a non-negative integer' };
  }
  return { name, points, checkpoints, distanceM, durationMs };
}

function validateCredentials(body) {
  body = body || {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const username = typeof body.username === 'string' ? body.username.trim() : '';

  if (!email || !email.includes('@') || email.length > 254) {
    return { error: 'A valid email is required' };
  }
  if (password.length < 8 || password.length > 200) {
    return { error: 'Password must contain between 8 and 200 characters' };
  }
  return { email, password, username };
}

function validateRun(body) {
  body = body || {};
  const durationMs = Number(body.durationMs);
  const distanceM = Number(body.distanceM);
  const points = body.points ?? [];
  const clientId = body.clientId ?? null;
  const courseId = body.courseId ?? null;

  if (!Number.isFinite(durationMs) || durationMs < 0 || !Number.isInteger(durationMs)) {
    return { error: 'durationMs must be a non-negative integer' };
  }
  if (!Number.isFinite(distanceM) || distanceM < 0) {
    return { error: 'distanceM must be a non-negative number' };
  }
  if (!Array.isArray(points) || points.length > 10000) {
    return { error: 'points must be an array with at most 10000 items' };
  }
  if (clientId !== null && (typeof clientId !== 'string' || !UUID_RE.test(clientId))) {
    return { error: 'clientId must be a UUID' };
  }
  if (courseId !== null && (typeof courseId !== 'string' || !UUID_RE.test(courseId))) {
    return { error: 'courseId must be a UUID' };
  }
  return { clientId, courseId, durationMs, distanceM, points, raceResults: body.raceResults ?? null };
}

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/auth/register', async (req, res, next) => {
  try {
    const input = validateCredentials(req.body);
    if (input.error) return res.status(400).json({ error: input.error });
    if (!input.username || input.username.length > 50) {
      return res.status(400).json({ error: 'username is required and must be at most 50 characters' });
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    let user;
    // The friend code is random: retry in the (very unlikely) case it is taken.
    for (let attempt = 1; !user; attempt++) {
      try {
        const result = await query(
          `INSERT INTO users (email, password_hash, username) VALUES ($1, $2, $3)
           RETURNING id, email, username, friend_code, created_at`,
          [input.email, passwordHash, input.username]
        );
        user = result.rows[0];
      } catch (error) {
        if (error.constraint !== 'users_friend_code_idx' || attempt >= 3) throw error;
      }
    }
    return res.status(201).json({ user: publicUser(user), token: createToken(user.id) });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'users_username_lower_idx') {
      return res.status(409).json({ error: 'Username is already taken' });
    }
    if (error.code === '23505') return res.status(409).json({ error: 'Email is already registered' });
    return next(error);
  }
});

app.post('/auth/login', async (req, res, next) => {
  try {
    const input = validateCredentials(req.body);
    if (input.error) return res.status(400).json({ error: input.error });

    const result = await query('SELECT * FROM users WHERE email = $1', [input.email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    return res.json({ user: publicUser(user), token: createToken(user.id) });
  } catch (error) {
    return next(error);
  }
});

app.get('/me', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      'SELECT id, email, username, friend_code, created_at FROM users WHERE id = $1',
      [req.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'User not found' });
    return res.json({ user: publicUser(result.rows[0]) });
  } catch (error) {
    return next(error);
  }
});

app.post('/runs', requireAuth, async (req, res, next) => {
  try {
    const input = validateRun(req.body);
    if (input.error) return res.status(400).json({ error: input.error });
    const startedAt = req.body.startedAt ? new Date(req.body.startedAt) : new Date();
    if (Number.isNaN(startedAt.getTime())) return res.status(400).json({ error: 'startedAt must be a valid date' });

    // Same clientId uploaded twice (offline queue retry) -> return the existing run.
    const result = await query(
      // course_id is kept only if the course belongs to the user or a friend (null otherwise)
      `INSERT INTO runs (user_id, client_id, started_at, duration_ms, distance_m, points, race_results, course_id)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb,
         (SELECT id FROM courses WHERE id = $8 AND (user_id = $1 OR ${areFriends('user_id', '$1')})))
       ON CONFLICT (user_id, client_id) DO NOTHING
       RETURNING ${RUN_COLUMNS}`,
      [
        req.userId,
        input.clientId,
        startedAt,
        input.durationMs,
        input.distanceM,
        JSON.stringify(input.points),
        JSON.stringify(input.raceResults),
        input.courseId,
      ]
    );
    if (result.rows[0]) return res.status(201).json({ run: publicRun(result.rows[0]) });

    const existing = await query(`SELECT ${RUN_COLUMNS} FROM runs WHERE user_id = $1 AND client_id = $2`, [
      req.userId,
      input.clientId,
    ]);
    return res.status(200).json({ run: publicRun(existing.rows[0]) });
  } catch (error) {
    return next(error);
  }
});

app.get('/runs', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT ${RUN_COLUMNS} FROM runs WHERE user_id = $1 ORDER BY started_at DESC`,
      [req.userId]
    );
    return res.json({ runs: result.rows.map(publicRun) });
  } catch (error) {
    return next(error);
  }
});

app.get('/runs/:id', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT ${RUN_COLUMNS} FROM runs WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Run not found' });
    return res.json({ run: publicRun(result.rows[0]) });
  } catch (error) {
    return next(error);
  }
});

app.delete('/runs/:id', requireAuth, async (req, res, next) => {
  try {
    const result = await query('DELETE FROM runs WHERE id = $1 AND user_id = $2 RETURNING id', [
      req.params.id,
      req.userId,
    ]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Run not found' });
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
});

app.post('/courses', requireAuth, async (req, res, next) => {
  try {
    const input = validateCourse(req.body);
    if (input.error) return res.status(400).json({ error: input.error });

    const result = await query(
      `INSERT INTO courses (user_id, name, points, checkpoints, distance_m, duration_ms)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)
       RETURNING ${COURSE_COLUMNS}`,
      [
        req.userId,
        input.name,
        JSON.stringify(input.points),
        JSON.stringify(input.checkpoints),
        input.distanceM,
        input.durationMs,
      ]
    );
    return res.status(201).json({ course: publicCourse(result.rows[0]) });
  } catch (error) {
    return next(error);
  }
});

// "Mes parcours": the user's own courses (friends' ones come from GET /friends/:userId).
app.get('/courses', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT ${COURSE_COLUMNS} FROM courses WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.userId]
    );
    return res.json({ courses: result.rows.map(publicCourse) });
  } catch (error) {
    return next(error);
  }
});

app.get('/courses/:id', requireAuth, async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Course not found' });
    // Visible to its creator and the creator's friends
    const result = await query(
      `SELECT ${COURSE_COLUMNS} FROM courses
       WHERE id = $1 AND (user_id = $2 OR ${areFriends('user_id', '$2')})`,
      [req.params.id, req.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Course not found' });
    return res.json({ course: publicCourse(result.rows[0]) });
  } catch (error) {
    return next(error);
  }
});

app.delete('/courses/:id', requireAuth, async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Course not found' });
    const result = await query('DELETE FROM courses WHERE id = $1 AND user_id = $2 RETURNING id', [
      req.params.id,
      req.userId,
    ]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Course not found' });
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
});

// Finds players by username prefix (case-insensitive) or exact friend code,
// with how they relate to the logged-in user: none | friend | incoming | outgoing.
app.get('/users/search', requireAuth, async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    if (q.length < 2 || q.length > 50) {
      return res.status(400).json({ error: 'q must contain between 2 and 50 characters' });
    }
    const pattern = `${q.replace(/[\\%_]/g, '\\$&')}%`;
    const result = await query(
      `SELECT u.id, u.username,
              CASE WHEN f.status = 'accepted' THEN 'friend'
                   WHEN f.requester_id = $1 THEN 'outgoing'
                   WHEN f.addressee_id = $1 THEN 'incoming'
                   ELSE 'none' END AS relation
       FROM users u
       LEFT JOIN friendships f
         ON (f.requester_id = $1 AND f.addressee_id = u.id)
         OR (f.addressee_id = $1 AND f.requester_id = u.id)
       WHERE u.id <> $1 AND (lower(u.username) LIKE $2 ESCAPE '\\' OR u.friend_code = $3)
       ORDER BY u.friend_code = $3 DESC, lower(u.username)
       LIMIT 20`,
      [req.userId, pattern, normalizeFriendCode(q)]
    );
    return res.json({ users: result.rows.map((u) => ({ id: u.id, username: u.username, relation: u.relation })) });
  } catch (error) {
    return next(error);
  }
});

// Friends of the logged-in user, plus the requests they received and sent.
app.get('/friends', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT u.id, u.username, f.status, f.requester_id, f.created_at, f.accepted_at
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
       WHERE f.requester_id = $1 OR f.addressee_id = $1
       ORDER BY lower(u.username)`,
      [req.userId]
    );
    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const row of result.rows) {
      if (row.status === 'accepted') friends.push(publicFriend(row));
      else if (row.requester_id === req.userId) outgoing.push(publicFriend(row));
      else incoming.push(publicFriend(row));
    }
    return res.json({ friends, incoming, outgoing });
  } catch (error) {
    return next(error);
  }
});

// Accepts the pending request sent by requesterId to the logged-in user.
async function acceptRequest(userId, requesterId) {
  const result = await query(
    `UPDATE friendships SET status = 'accepted', accepted_at = NOW()
     WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending'
     RETURNING accepted_at, created_at`,
    [requesterId, userId]
  );
  return result.rows[0] || null;
}

// Sends a friend request by username or friend code. If that player already
// asked the logged-in user, the two become friends right away.
app.post('/friends/requests', requireAuth, async (req, res, next) => {
  try {
    let target;
    if (req.body?.friendCode !== undefined) {
      const code = normalizeFriendCode(req.body.friendCode);
      if (!code) return res.status(400).json({ error: 'friendCode must be 8 letters or digits' });
      target = (await query('SELECT id, username FROM users WHERE friend_code = $1', [code])).rows[0];
    } else {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      if (!username || username.length > 50) {
        return res.status(400).json({ error: 'username or friendCode is required' });
      }
      target = (await query('SELECT id, username FROM users WHERE lower(username) = lower($1)', [username])).rows[0];
    }
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.id === req.userId) return res.status(400).json({ error: 'You cannot add yourself' });

    let accepted = await acceptRequest(req.userId, target.id);
    if (accepted) return res.json({ relation: 'friend', user: publicFriend({ ...target, ...accepted }) });

    const inserted = await query(
      `INSERT INTO friendships (requester_id, addressee_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING
       RETURNING created_at, accepted_at`,
      [req.userId, target.id]
    );
    if (inserted.rows[0]) {
      return res.status(201).json({ relation: 'outgoing', user: publicFriend({ ...target, ...inserted.rows[0] }) });
    }

    // Both players asked at the same time: the other request won the insert.
    accepted = await acceptRequest(req.userId, target.id);
    if (accepted) return res.json({ relation: 'friend', user: publicFriend({ ...target, ...accepted }) });

    const existing = await query(
      `SELECT status FROM friendships
       WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)`,
      [req.userId, target.id]
    );
    const error = existing.rows[0]?.status === 'accepted' ? 'Already friends' : 'Friend request already sent';
    return res.status(409).json({ error });
  } catch (error) {
    return next(error);
  }
});

app.post('/friends/requests/:userId/accept', requireAuth, async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.userId)) return res.status(404).json({ error: 'Friend request not found' });
    const accepted = await acceptRequest(req.userId, req.params.userId);
    if (!accepted) return res.status(404).json({ error: 'Friend request not found' });
    const user = (await query('SELECT id, username FROM users WHERE id = $1', [req.params.userId])).rows[0];
    return res.json({ relation: 'friend', user: publicFriend({ ...user, ...accepted }) });
  } catch (error) {
    return next(error);
  }
});

// A friend's page: their courses (which the user can race) and latest runs.
app.get('/friends/:userId', requireAuth, async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.userId)) return res.status(404).json({ error: 'Friend not found' });
    const friend = (
      await query(
        `SELECT u.id, u.username, f.created_at, f.accepted_at
         FROM users u
         JOIN friendships f ON f.status = 'accepted'
           AND ((f.requester_id = $1 AND f.addressee_id = u.id) OR (f.addressee_id = $1 AND f.requester_id = u.id))
         WHERE u.id = $2`,
        [req.userId, req.params.userId]
      )
    ).rows[0];
    if (!friend) return res.status(404).json({ error: 'Friend not found' });

    const [courses, runs, stats] = await Promise.all([
      query(`SELECT ${COURSE_COLUMNS} FROM courses WHERE user_id = $1 ORDER BY created_at DESC`, [friend.id]),
      query(
        `SELECT r.id, r.course_id, c.name AS course_name, r.started_at, r.duration_ms, r.distance_m
         FROM runs r LEFT JOIN courses c ON c.id = r.course_id
         WHERE r.user_id = $1 ORDER BY r.started_at DESC LIMIT 20`,
        [friend.id]
      ),
      query('SELECT count(*)::int AS runs, COALESCE(sum(distance_m), 0) AS distance_m FROM runs WHERE user_id = $1', [
        friend.id,
      ]),
    ]);
    return res.json({
      friend: publicFriend(friend),
      stats: { runs: stats.rows[0].runs, distanceM: Number(stats.rows[0].distance_m) },
      courses: courses.rows.map(publicCourse),
      runs: runs.rows.map((r) => ({
        id: r.id,
        courseId: r.course_id,
        courseName: r.course_name,
        startedAt: r.started_at,
        durationMs: r.duration_ms,
        distanceM: r.distance_m,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

// Removes a friend, declines a received request or cancels a sent one.
app.delete('/friends/:userId', requireAuth, async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.userId)) return res.status(404).json({ error: 'Friend not found' });
    const result = await query(
      `DELETE FROM friendships
       WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)
       RETURNING status`,
      [req.userId, req.params.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Friend not found' });
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
});

// Courses the user can race (their own and their friends'), without the
// track, with the number of ranked players and the user's best time / rank.
app.get('/leaderboards', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `WITH visible AS (
         SELECT id, user_id, name, distance_m, duration_ms, created_at FROM courses
         WHERE user_id = $1 OR ${areFriends('user_id', '$1')}
       ),
       best AS (
         SELECT r.course_id, r.user_id, min(r.duration_ms) AS best_ms
         FROM runs r JOIN visible v ON v.id = r.course_id
         WHERE ${VALID_RACE}
         GROUP BY r.course_id, r.user_id
       )
       SELECT v.*, u.username AS creator_name,
              (SELECT count(*)::int FROM best b WHERE b.course_id = v.id) AS players,
              me.best_ms AS my_best_ms,
              CASE WHEN me.best_ms IS NOT NULL THEN
                (SELECT count(*)::int + 1 FROM best b WHERE b.course_id = v.id AND b.best_ms < me.best_ms)
              END AS my_rank
       FROM visible v
       JOIN users u ON u.id = v.user_id
       LEFT JOIN best me ON me.course_id = v.id AND me.user_id = $1
       ORDER BY v.created_at DESC`,
      [req.userId]
    );
    return res.json({
      courses: result.rows.map((c) => ({
        id: c.id,
        name: c.name,
        creatorId: c.user_id,
        creatorName: c.creator_name,
        distanceM: c.distance_m,
        durationMs: c.duration_ms,
        players: c.players,
        myBestMs: c.my_best_ms,
        myRank: c.my_rank,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

// Ranking of a course: best valid race per player.
//   scope=all (default): everyone who raced it; scope=friends: the user and their friends.
app.get('/courses/:id/leaderboard', requireAuth, async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Course not found' });
    const scope = req.query.scope ?? 'all';
    if (scope !== 'all' && scope !== 'friends') {
      return res.status(400).json({ error: 'scope must be all or friends' });
    }
    const course = (
      await query(
        `SELECT ${COURSE_COLUMNS} FROM courses
         WHERE id = $1 AND (user_id = $2 OR ${areFriends('user_id', '$2')})`,
        [req.params.id, req.userId]
      )
    ).rows[0];
    if (!course) return res.status(404).json({ error: 'Course not found' });

    const result = await query(
      `WITH best AS (
         SELECT DISTINCT ON (r.user_id) r.user_id, r.id AS run_id, r.duration_ms, r.started_at
         FROM runs r
         WHERE r.course_id = $1 AND ${VALID_RACE}
           AND ($3 = 'all' OR r.user_id = $2 OR ${areFriends('r.user_id', '$2')})
         ORDER BY r.user_id, r.duration_ms, r.started_at
       )
       SELECT RANK() OVER (ORDER BY b.duration_ms)::int AS rank, b.*, u.username
       FROM best b JOIN users u ON u.id = b.user_id
       ORDER BY b.duration_ms, b.started_at`,
      [course.id, req.userId, scope]
    );
    const entries = result.rows.map((e) => ({
      rank: e.rank,
      userId: e.user_id,
      username: e.username,
      durationMs: e.duration_ms,
      runId: e.run_id,
      startedAt: e.started_at,
      isMe: e.user_id === req.userId,
    }));
    const { points, checkpoints, ...summary } = publicCourse(course);
    return res.json({
      course: summary,
      scope,
      total: entries.length,
      entries: entries.slice(0, 50),
      me: entries.find((e) => e.isMe) || null,
    });
  } catch (error) {
    return next(error);
  }
});

// Notifications of the logged-in user, newest first (30 max). One kind for now:
//   ghost_beaten: another player beat the user's ghost (the recording of one
//   of their courses) with a race that counts in the leaderboards.
// created_at is cut to the millisecond so the date sent back to /seen matches.
app.get('/notifications', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT r.id AS run_id, r.duration_ms, date_trunc('milliseconds', r.created_at) AS created_at,
              u.id AS user_id, u.username, c.id AS course_id, c.name AS course_name, c.duration_ms AS ghost_ms,
              date_trunc('milliseconds', r.created_at) > me.notifications_seen_at AS unread
       FROM courses c
       JOIN users me ON me.id = c.user_id
       JOIN runs r ON r.course_id = c.id
       JOIN users u ON u.id = r.user_id
       WHERE c.user_id = $1 AND r.user_id <> $1 AND r.duration_ms < c.duration_ms AND ${VALID_RACE}
       ORDER BY r.created_at DESC
       LIMIT 30`,
      [req.userId]
    );
    const notifications = result.rows.map((n) => ({
      id: n.run_id,
      type: 'ghost_beaten',
      createdAt: n.created_at,
      unread: n.unread,
      user: { id: n.user_id, username: n.username },
      course: { id: n.course_id, name: n.course_name },
      durationMs: n.duration_ms,
      ghostMs: n.ghost_ms,
    }));
    return res.json({ notifications, unread: notifications.filter((n) => n.unread).length });
  } catch (error) {
    return next(error);
  }
});

// Marks the notifications up to `until` (createdAt of the newest one shown) as
// read. Without `until`: everything up to now.
app.post('/notifications/seen', requireAuth, async (req, res, next) => {
  try {
    const until = req.body?.until ? new Date(req.body.until) : new Date();
    if (Number.isNaN(until.getTime())) return res.status(400).json({ error: 'until must be a valid date' });
    await query(
      'UPDATE users SET notifications_seen_at = GREATEST(notifications_seen_at, $2) WHERE id = $1',
      [req.userId, until]
    );
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  return res.status(500).json({ error: 'Internal server error' });
});

async function start() {
  app.listen(port, () => console.log(`GeoRace backend listening on port ${port}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Unable to start GeoRace backend:', error);
    process.exitCode = 1;
  });
}

module.exports = app;
