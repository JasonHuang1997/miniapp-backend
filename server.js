import express from 'express';
import { validate } from '@tma.js/init-data-node';
import pg from 'pg';

const app = express();
app.use(express.json());

import service from './src/service.ts';

// 数据库连接：从 service.load().db.url 拿，不是 process.env
const { db } = service.load();
const pool = new pg.Pool({
  connectionString: db.url,
  max: 1,
  idleTimeoutMillis: 10000,
  ssl: { rejectUnauthorized: false }
});

const BOT_TOKEN = service.input().botToken.expose();

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      telegram_id BIGINT PRIMARY KEY,
      first_name TEXT,
      points INT DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS checkins (
      id SERIAL PRIMARY KEY,
      telegram_id BIGINT REFERENCES users(telegram_id),
      checkin_date DATE NOT NULL,
      reward INT DEFAULT 0,
      UNIQUE(telegram_id, checkin_date)
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      reward INT NOT NULL,
      is_active BOOLEAN DEFAULT TRUE
    );
    CREATE TABLE IF NOT EXISTS user_tasks (
      id SERIAL PRIMARY KEY,
      telegram_id BIGINT REFERENCES users(telegram_id),
      task_id INT REFERENCES tasks(id),
      completed_at TIMESTAMPTZ,
      UNIQUE(telegram_id, task_id)
    );
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      region TEXT,
      price NUMERIC,
      description TEXT,
      image_url TEXT,
      stock INT DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS coupons (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      discount NUMERIC,
      stock INT DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS user_coupons (
      id SERIAL PRIMARY KEY,
      telegram_id BIGINT REFERENCES users(telegram_id),
      coupon_id INT REFERENCES coupons(id),
      redeemed_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  console.log('Database tables ensured');
}

async function authMiddleware(req, res, next) {
  const [authType, authData = ''] = (req.header('authorization') || '').split(' ');
  if (authType !== 'tma') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const initData = await validate(authData, BOT_TOKEN, { expiresIn: 3600 });
    res.locals.userId = initData.user.id;
    res.locals.firstName = initData.user.first_name;
    next();
  } catch (e) {
    console.error('initData validation failed:', e.message || e);
    return res.status(401).json({ error: 'Invalid init data' });
  }
}

app.get('/', (req, res) => res.send('OK'));

app.post('/api/auth', authMiddleware, async (req, res) => {
  const { userId, firstName } = res.locals;
  await pool.query(
    `INSERT INTO users (telegram_id, first_name) VALUES ($1, $2)
     ON CONFLICT (telegram_id) DO UPDATE SET first_name = $2`,
    [userId, firstName]
  );
  const result = await pool.query('SELECT points FROM users WHERE telegram_id = $1', [userId]);
  res.json({ userId, firstName, points: result.rows[0]?.points || 0 });
});

app.post('/api/checkin', authMiddleware, async (req, res) => {
  const { userId } = res.locals;
  const today = new Date().toISOString().slice(0, 10);
  try {
    await pool.query(
      'INSERT INTO checkins (telegram_id, checkin_date, reward) VALUES ($1, $2, 10)',
      [userId, today]
    );
    await pool.query(
      'UPDATE users SET points = points + 10 WHERE telegram_id = $1',
      [userId]
    );
    const result = await pool.query('SELECT points FROM users WHERE telegram_id = $1', [userId]);
    res.json({ success: true, points: result.rows[0].points });
  } catch (e) {
    if (e.code === '23505') {
      return res.json({ success: false, message: '今日已签到' });
    }
    throw e;
  }
});

initDb()
  .then(() => {
    app.listen(service.port(), '0.0.0.0', () => {
      console.log(`Listening on ${service.port()}`);
    });
  })
  .catch(err => {
    console.error('DB init failed:', err);
    process.exit(1);
  });