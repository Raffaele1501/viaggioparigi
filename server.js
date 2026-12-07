const express  = require('express');
const Database = require('better-sqlite3');
const crypto   = require('crypto');
const fs       = require('fs');
const path     = require('path');

const app  = express();
const PORT = process.env.PORT || 1226;

// ── SECRET ──────────────────────────────────────────────
const secretFile = path.join(__dirname, '.secret');
let SECRET = process.env.SECRET || '';
if (!SECRET) {
  if (fs.existsSync(secretFile)) {
    SECRET = fs.readFileSync(secretFile, 'utf8').trim();
  } else {
    SECRET = crypto.randomBytes(3).toString('hex');
    fs.writeFileSync(secretFile, SECRET, { mode: 0o600 });
  }
}
console.log(`
╔══════════════════════════════════╗
║  CODICE ACCESSO: ${SECRET.padEnd(14)}  ║
║  Condividilo con la tua ragazza  ║
╚══════════════════════════════════╝
Parigi 2026 → http://localhost:${PORT}
`);

// ── DATABASE ─────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'parigi.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS places (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    address     TEXT DEFAULT '',
    category    TEXT DEFAULT 'altro',
    note        TEXT DEFAULT '',
    date        TEXT,
    start_time  TEXT,
    end_time    TEXT,
    lat         REAL,
    lng         REAL,
    is_wishlist INTEGER DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now'))
  )
`);

const clients = new Set();
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── COOKIE HELPER ────────────────────────────────────────
function getCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k.trim() === name) return decodeURIComponent(v.join('=').trim());
  }
  return null;
}

// ── AUTH ─────────────────────────────────────────────────
function requireSecret(req, res, next) {
  // Cookie is the primary mechanism; X-Secret header kept for curl/testing
  const token = getCookie(req, 'session') || req.headers['x-secret'];
  if (token !== SECRET) return res.status(401).json({ error: 'Non autorizzato' });
  next();
}

// ── VALIDATION ───────────────────────────────────────────
const VALID_CATS  = new Set(['monumento','museo','ristorante','shopping','parco','altro']);
const VALID_DATES = new Set(['2026-12-18','2026-12-19','2026-12-20','2026-12-21']);
const ID_RE       = /^[A-Za-z0-9_-]{1,40}$/;
const TIME_RE     = /^\d{2}:\d{2}$/;

function validatePlace(p) {
  if (!p.name || typeof p.name !== 'string' || !p.name.trim()) return 'nome mancante';
  if (p.name.length    > 120) return 'nome troppo lungo (max 120)';
  if ((p.address||'').length > 250) return 'indirizzo troppo lungo (max 250)';
  if ((p.note||'').length    > 500) return 'nota troppo lunga (max 500)';
  if (p.category   && !VALID_CATS.has(p.category))               return 'categoria non valida';
  if (p.date       && !VALID_DATES.has(p.date))                  return 'data non valida';
  if (p.start_time && !TIME_RE.test(p.start_time))               return 'orario inizio non valido';
  if (p.end_time   && !TIME_RE.test(p.end_time))                 return 'orario fine non valido';
  if (p.id && !ID_RE.test(String(p.id)))                         return 'id non valido';
  if (p.lat != null && (typeof p.lat !== 'number' || isNaN(p.lat))) return 'lat non valida';
  if (p.lng != null && (typeof p.lng !== 'number' || isNaN(p.lng))) return 'lng non valida';
  return null;
}

// ── ROUTES ───────────────────────────────────────────────
app.post('/api/login', (req, res) => {
  const { secret } = req.body;
  if (secret !== SECRET) return res.status(401).json({ error: 'Codice non corretto' });
  res.cookie('session', SECRET, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    // secure: true  ← enable when serving over HTTPS
  });
  res.json({ ok: true });
});

app.post('/api/logout', (_req, res) => {
  res.clearCookie('session', { path: '/' });
  res.json({ ok: true });
});

app.get('/api/stream', requireSecret, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });
  res.write('data: connected\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

function broadcast() {
  clients.forEach(c => c.write('data: update\n\n'));
}

app.get('/api/places', requireSecret, (_req, res) => {
  res.json(db.prepare('SELECT * FROM places ORDER BY date, start_time, created_at').all());
});

app.post('/api/places', requireSecret, (req, res) => {
  const p   = req.body;
  const err = validatePlace(p);
  if (err) return res.status(400).json({ error: err });
  db.prepare(`
    INSERT OR REPLACE INTO places
      (id, name, address, category, note, date, start_time, end_time, lat, lng, is_wishlist)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    p.id || String(Date.now()),
    p.name.trim(), (p.address||'').trim(), p.category || 'altro', (p.note||'').trim(),
    p.date || null, p.start_time || null, p.end_time || null,
    p.lat  || null, p.lng        || null,
    p.is_wishlist ? 1 : 0
  );
  broadcast();
  res.json({ ok: true });
});

app.delete('/api/places/:id', requireSecret, (req, res) => {
  if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: 'ID non valido' });
  db.prepare('DELETE FROM places WHERE id = ?').run(req.params.id);
  broadcast();
  res.json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => {});
