import express from 'express';
import { validate } from '@tma.js/init-data-node';
import pg from 'pg';

const app = express();
app.use(express.json());

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const BOT_TOKEN = process.env.BOT_TOKEN;

// 验证 initData 的中间件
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
    return res.status(401).json({ error: 'Invalid init data' });
  }
}

// 健康检查（Render 用）
app.get('/', (req, res) => res.send('OK'));

// 认证 + 获取用户信息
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

// 签到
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
    if (e.code === '23505') { // 唯一约束冲突，今天已签到
      return res.json({ success: false, message: '今日已签到' });
    }
    throw e;
  }
});

const port = process.env.PORT || 10000;
app.listen(port, '0.0.0.0', () => console.log(`Listening on ${port}`));