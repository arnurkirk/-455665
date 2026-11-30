// Локальный сервер портфолио: Node.js >= 22.5, встроенная SQLite.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'portfolio.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
const sessions = new Map();
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MIME = {
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml',
  '.ico':'image/x-icon','.webp':'image/webp'
};

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'same-origin',
    ...headers
  });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 20_000) { reject(new Error('Слишком большой запрос.')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); }
      catch { reject(new Error('Некорректные данные.')); }
    });
    req.on('error', reject);
  });
}
function cookieToken(req) {
  const cookies = (req.headers.cookie || '').split(';');
  const entry = cookies.map(v => v.trim()).find(v => v.startsWith('portfolio_session='));
  return entry ? decodeURIComponent(entry.slice('portfolio_session='.length)) : '';
}
function currentUser(req) {
  const token = cookieToken(req);
  const session = sessions.get(token);
  if (!session || session.expires < Date.now()) {
    if (token) sessions.delete(token);
    return null;
  }
  return db.prepare('SELECT id, full_name, phone, email FROM users WHERE id = ?').get(session.userId) || null;
}
function publicUser(row) {
  return { id: row.id, fullName: row.full_name, phone: row.phone, email: row.email };
}
function setSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, expires: Date.now() + SESSION_MS });
  res.setHeader('Set-Cookie', `portfolio_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`);
}
function clearSession(req, res) {
  const token = cookieToken(req);
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', 'portfolio_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}
function passwordHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function safeEqual(a, b) {
  const aa = Buffer.from(a, 'hex'), bb = Buffer.from(b, 'hex');
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}
async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/me') {
    const user = currentUser(req);
    return send(res, 200, { user: user ? publicUser(user) : null });
  }
  if (req.method === 'POST' && url.pathname === '/api/register') {
    let body;
    try { body = await readBody(req); } catch (e) { return send(res, 400, { error: e.message }); }
    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (fullName.length < 2 || fullName.length > 80) return send(res, 400, { error: 'Укажи имя и фамилию (2–80 символов).' });
    if (phone.length < 6 || phone.length > 24) return send(res, 400, { error: 'Проверь номер телефона.' });
    if (!validEmail(email)) return send(res, 400, { error: 'Проверь адрес электронной почты.' });
    if (password.length < 8 || password.length > 200) return send(res, 400, { error: 'Пароль должен содержать от 8 до 200 символов.' });
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = passwordHash(password, salt);
    try {
      const result = db.prepare('INSERT INTO users (full_name, phone, email, password_hash, password_salt) VALUES (?, ?, ?, ?, ?)')
        .run(fullName, phone, email, hash, salt);
      const user = db.prepare('SELECT id, full_name, phone, email FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
      setSession(res, user.id);
      return send(res, 201, { user: publicUser(user) });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return send(res, 409, { error: 'Аккаунт с такой почтой уже существует.' });
      return send(res, 500, { error: 'Не удалось создать аккаунт.' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/login') {
    let body;
    try { body = await readBody(req); } catch (e) { return send(res, 400, { error: e.message }); }
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const row = db.prepare('SELECT id, full_name, phone, email, password_hash, password_salt FROM users WHERE email = ? COLLATE NOCASE').get(email);
    if (!row || !safeEqual(passwordHash(password, row.password_salt), row.password_hash))
      return send(res, 401, { error: 'Неверная почта или пароль.' });
    setSession(res, row.id);
    return send(res, 200, { user: publicUser(row) });
  }
  if (req.method === 'POST' && url.pathname === '/api/logout') {
    clearSession(req, res);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'API-маршрут не найден.' });
}
function serveStatic(req, res, url) {
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = '/'; }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(ROOT, '.' + pathname);
  if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, 'index.html'))
    return send(res, 403, { error: 'Доступ запрещён.' });
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options':'nosniff' });
    fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url).catch(() => send(res, 500, { error: 'Внутренняя ошибка сервера.' }));
  serveStatic(req, res, url);
});
server.listen(PORT, HOST, () => {
  console.log(`Сайт запущен: http://${HOST}:${PORT}`);
  console.log(`База аккаунтов: ${path.join(DATA_DIR, 'portfolio.sqlite')}`);
  console.log('Для остановки нажми Ctrl+C.');
});
process.on('SIGINT', () => { db.close(); process.exit(0); });
process.on('SIGTERM', () => { db.close(); process.exit(0); });
