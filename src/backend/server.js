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
    createdAt: user.created_at,
  };
}

const RUN_COLUMNS = 'id, client_id, course_id, started_at, duration_ms, distance_m, points, race_results, created_at';
const COURSE_COLUMNS = 'id, name, points, checkpoints, distance_m, duration_ms, created_at';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    name: course.name,
    points: course.points,
    checkpoints: course.checkpoints,
    distanceM: course.distance_m,
    durationMs: course.duration_ms,
    createdAt: course.created_at,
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
    const result = await query(
      'INSERT INTO users (email, password_hash, username) VALUES ($1, $2, $3) RETURNING id, email, username, created_at',
      [input.email, passwordHash, input.username]
    );
    const user = result.rows[0];
    return res.status(201).json({ user: publicUser(user), token: createToken(user.id) });
  } catch (error) {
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
      'SELECT id, email, username, created_at FROM users WHERE id = $1',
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
      // course_id is kept only if the course belongs to the user (null otherwise)
      `INSERT INTO runs (user_id, client_id, started_at, duration_ms, distance_m, points, race_results, course_id)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, (SELECT id FROM courses WHERE id = $8 AND user_id = $1))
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

// Courses are private for now: a user only sees their own.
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
    const result = await query(`SELECT ${COURSE_COLUMNS} FROM courses WHERE id = $1 AND user_id = $2`, [
      req.params.id,
      req.userId,
    ]);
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
