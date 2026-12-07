const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 1226;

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

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/stream', (req, res) => {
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

app.get('/api/places', (_req, res) => {
  res.json(db.prepare('SELECT * FROM places ORDER BY date, start_time, created_at').all());
});

app.post('/api/places', (req, res) => {
  const p = req.body;
  db.prepare(`
    INSERT OR REPLACE INTO places
      (id, name, address, category, note, date, start_time, end_time, lat, lng, is_wishlist)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    p.id || String(Date.now()),
    p.name, p.address || '', p.category || 'altro', p.note || '',
    p.date || null, p.start_time || null, p.end_time || null,
    p.lat || null, p.lng || null,
    p.is_wishlist ? 1 : 0
  );
  broadcast();
  res.json({ ok: true });
});

app.delete('/api/places/:id', (req, res) => {
  db.prepare('DELETE FROM places WHERE id = ?').run(req.params.id);
  broadcast();
  res.json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\nParigi 2026 → http://localhost:${PORT}\n`);
});
