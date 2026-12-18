'use strict';
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
// Railway sets RAILWAY_VOLUME_MOUNT_PATH when a volume is attached; prefer it so the draw survives redeploys.
const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR || path.join(__dirname, 'data');
const PERSISTENT = !!process.env.RAILWAY_VOLUME_MOUNT_PATH || !process.env.RAILWAY_ENVIRONMENT;
const DATA_FILE = path.join(DATA_DIR, 'draw.json');
const MAX_FAILS_PER_LOGIN = 5;      // wrong passwords before a login is locked
const MAX_FAILS_PER_IP = 20;        // wrong passwords from one IP before it is locked
const LOCK_MINUTES = 15;
const MAX_CHECKS_PER_IP = Number(process.env.MAX_CHECKS_PER_IP || 0); // 0 = off (office Wi-Fi shares one IP)
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) {
  console.warn('WARNING: set ADMIN_PASSWORD (10+ characters) to enable the organizer page.');
}
fs.mkdirSync(DATA_DIR, { recursive: true });
console.log(`Saving draw in ${DATA_DIR}` + (PERSISTENT ? '' : ' — WARNING: no Railway volume attached, the draw will be lost on every redeploy'));

// ---------- storage (one small JSON file, written atomically) ----------
function load() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return null; }
}
function save(d) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d));
  fs.renameSync(tmp, DATA_FILE);
}
let draw = load();

// ---------- crypto ----------
const normId = s => String(s || '').trim().toLowerCase().replace(/[^a-z0-9@._-]/g, '');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const idHash = (loginId, salt) => sha(salt + '|id|' + normId(loginId));
const ipHash = ip => sha('ip|' + (draw ? draw.salt : '') + '|' + ip).slice(0, 16);
const keyFor = (pw, salt) => crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), 32, { N: 16384, r: 8, p: 1 });
function seal(obj, pw) {
  const salt = crypto.randomBytes(16).toString('base64');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(pw, salt), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { salt, iv: iv.toString('base64'), ct: ct.toString('base64'), tag: c.getAuthTag().toString('base64') };
}
function open(box, pw) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(pw, box.salt), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(box.ct, 'base64')), d.final()]).toString('utf8'));
  } catch { return null; }
}
const makePw = () => Array.from({ length: 8 }, () => ABC[crypto.randomInt(ABC.length)]).join('');
function makeId(name, serial) {
  const parts = name.toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, '').split(' ').filter(Boolean);
  const first = parts.find(p => p.length > 1) || parts[0] || 'santa';
  return first + String(serial).padStart(2, '0');
}
function parseList(text) {
  return String(text || '').split('\n').map(s => s.trim()).filter(Boolean).map((line, i) => {
    const email = (line.match(/[^\s,;<>]+@[^\s,;<>]+\.[a-z]{2,}/i) || [])[0] || '';
    let rest = line.replace(email, ' ').replace(/[<>]/g, ' ');
    const num = rest.match(/(?:^|[\s,;])(\d{1,4})(?=[\s,;]*$)/);
    const serial = num ? +num[1] : i + 1;
    if (num) rest = rest.slice(0, num.index);
    return { name: rest.replace(/[\t,;]+/g, ' ').replace(/\s+/g, ' ').trim(), serial, email: email.toLowerCase() };
  }).filter(r => r.name);
}

// ---------- rate limiting (in memory) ----------
const fails = new Map(); // key -> {n, until}
function locked(key) { const f = fails.get(key); return f && f.until > Date.now() ? f : null; }
function fail(key, max) {
  const f = fails.get(key) || { n: 0, until: 0 };
  if (f.until && f.until < Date.now()) { f.n = 0; f.until = 0; }
  f.n++; if (f.n >= max) f.until = Date.now() + LOCK_MINUTES * 60e3;
  fails.set(key, f);
}

// ---------- app ----------
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000',
    'Cache-Control': 'no-store'
  });
  next();
});

function admin(req, res, next) {
  const h = req.headers.authorization || '';
  const [user, pass] = Buffer.from(h.replace(/^Basic /, ''), 'base64').toString().split(':');
  const ok = ADMIN_PASSWORD.length >= 10 && pass &&
    crypto.timingSafeEqual(Buffer.from(sha(pass)), Buffer.from(sha(ADMIN_PASSWORD)));
  if (ok) return next();
  const ip = req.ip;
  if (h) fail('admin|' + ip, 10);
  if (locked('admin|' + ip)) return res.status(429).send('Too many attempts. Try again later.');
  res.set('WWW-Authenticate', 'Basic realm="ETPL Secret Santa organizer"').status(401).send('Organizer login required.');
}

app.get('/organizer', admin, (req, res) => res.sendFile(path.join(__dirname, 'views', 'organizer.html')));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', extensions: ['html'] }));

app.get('/api/state', (req, res) => res.json({ live: !!draw }));

app.post('/api/reveal', (req, res) => {
  if (!draw) return res.status(400).json({ error: 'Logins haven\u2019t been issued yet. Check back soon!' });
  const ip = req.ip;
  const { id, pw } = req.body || {};
  if (!id || !pw) return res.status(400).json({ error: 'Enter both your login ID and password.' });
  if (locked('ip|' + ip)) return res.status(429).json({ error: `Too many wrong attempts from this network. Try again in ${LOCK_MINUTES} minutes.` });
  const h = idHash(id, draw.salt);
  if (locked('id|' + h)) return res.status(429).json({ error: `This login is locked after too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.` });
  const entry = draw.entries[h];
  const data = entry ? open(entry.box, pw) : null;
  if (!data) {
    fail('ip|' + ip, MAX_FAILS_PER_IP);
    if (entry) fail('id|' + h, MAX_FAILS_PER_LOGIN);
    return res.status(401).json({ error: 'Login ID or password is incorrect.' });
  }
  if (entry.checkedAt) {
    // A login stays tied to the network (IP) it was first used from: same IP may view again, others are refused.
    if (entry.ip === ipHash(ip)) { entry.lastSeenAt = Date.now(); save(draw); return res.json({ me: data.me, child: data.child, again: true }); }
    return res.status(409).json({ error: 'This login was already used from a different network. If that wasn\u2019t you, please tell the organizer.' });
  }
  if (MAX_CHECKS_PER_IP > 0) {
    const n = Object.values(draw.entries).filter(e => e.ip === ipHash(ip)).length;
    if (n >= MAX_CHECKS_PER_IP) return res.status(429).json({ error: 'This network has already been used to check. Please use your own connection.' });
  }
  entry.checkedAt = Date.now();
  entry.ip = ipHash(ip);
  save(draw);
  res.json({ me: data.me, child: data.child });
});

// ----- organizer API -----
app.get('/api/admin/status', admin, (req, res) => {
  if (!draw) return res.json({ live: false, persistent: PERSISTENT });
  const list = Object.values(draw.entries).map(e => ({ id: e.id, checkedAt: e.checkedAt || null })).sort((a, b) => a.id.localeCompare(b.id));
  res.json({ live: true, persistent: PERSISTENT, count: list.length, createdAt: draw.createdAt, checked: list.filter(x => x.checkedAt).length, list });
});

app.post('/api/admin/draw', admin, (req, res) => {
  const rows = parseList(req.body && req.body.list);
  if (draw && !(req.body && req.body.replace)) return res.status(409).json({ error: 'A draw is already live. Confirm to replace it.' });
  const seen = new Set(), dups = [];
  rows.forEach(r => { const k = r.name.toLowerCase(); if (seen.has(k)) dups.push(r.name); seen.add(k); });
  if (dups.length) return res.status(400).json({ error: 'These names appear twice: ' + dups.join(', ') });
  if (rows.length < 3) return res.status(400).json({ error: 'Add at least 3 people.' });
  const list = rows.map(r => ({ ...r, id: r.email || makeId(r.name, r.serial), pw: makePw() }));
  const ids = new Set(); list.forEach(c => { while (ids.has(normId(c.id))) c.id += 'x'; ids.add(normId(c.id)); });
  // Sattolo's algorithm: one gift chain, nobody draws themselves, no two-person swaps.
  const p = list.map((_, i) => i);
  for (let i = p.length - 1; i > 0; i--) { const j = crypto.randomInt(i); [p[i], p[j]] = [p[j], p[i]]; }
  const salt = crypto.randomBytes(16).toString('base64');
  const entries = {};
  list.forEach((c, i) => { entries[idHash(c.id, salt)] = { id: normId(c.id), box: seal({ me: c.name, child: list[p[i]].name }, c.pw) }; });
  p.length = 0;
  draw = { salt, createdAt: Date.now(), entries };
  save(draw);
  fails.clear();
  // Passwords are returned once and never stored.
  res.json({ creds: list.sort((a, b) => a.serial - b.serial).map(c => ({ serial: c.serial, name: c.name, id: c.id, pw: c.pw })) });
});

app.post('/api/admin/reopen', admin, (req, res) => {
  if (!draw) return res.status(400).json({ error: 'No draw.' });
  const e = Object.values(draw.entries).find(x => x.id === normId(req.body && req.body.id));
  if (!e) return res.status(404).json({ error: 'Login not found.' });
  delete e.checkedAt; delete e.ip; delete e.lastSeenAt; save(draw);
  fails.delete('id|' + idHash(e.id, draw.salt));
  res.json({ ok: true });
});

app.post('/api/admin/clear', admin, (req, res) => {
  draw = null; try { fs.unlinkSync(DATA_FILE); } catch {}
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`ETPL Secret Santa running on port ${PORT}`));
