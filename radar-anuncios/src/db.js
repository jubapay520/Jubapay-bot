// Banco de dados SQLite (módulo nativo node:sqlite — sem dependências compiladas).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'radar.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'meta',
  page_id TEXT,
  page_name TEXT,
  bodies TEXT,             -- JSON array
  titles TEXT,             -- JSON array
  descriptions TEXT,       -- JSON array
  captions TEXT,           -- JSON array
  snapshot_url TEXT,       -- sem access_token
  platforms TEXT,          -- JSON array
  languages TEXT,          -- JSON array
  eu_total_reach INTEGER,
  target_ages TEXT,        -- JSON
  target_locations TEXT,   -- JSON
  beneficiary_payers TEXT, -- JSON
  creation_time TEXT,
  start_time TEXT,
  countries TEXT,          -- JSON array (países em que a busca encontrou o anúncio)
  niches TEXT,             -- JSON array
  keywords TEXT,           -- JSON array
  fingerprint TEXT,        -- impressão digital do texto (para contar variações)
  collation_count INTEGER, -- variações informadas pelo Apify (quando houver)
  format TEXT,             -- VIDEO | VSL | FOTO | CARROSSEL | null
  video_url TEXT,
  image_url TEXT,
  video_duration REAL,
  cta_text TEXT,
  link_url TEXT,
  instagram_handle TEXT,
  media_checked_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  first_seen_date TEXT NOT NULL, -- data de Brasília
  active INTEGER NOT NULL DEFAULT 1,
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ads_active ON ads(active);
CREATE INDEX IF NOT EXISTS idx_ads_page ON ads(page_id);
CREATE INDEX IF NOT EXISTS idx_ads_fp ON ads(page_id, fingerprint);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,           -- agendada | nova-tentativa | manual | externa
  run_date TEXT NOT NULL,       -- data de Brasília
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,         -- rodando | ok | parcial | erro
  ads_found INTEGER DEFAULT 0,
  requests INTEGER DEFAULT 0,
  error TEXT,
  log TEXT                      -- JSON array de linhas
);

CREATE TABLE IF NOT EXISTS top_daily (
  date TEXT NOT NULL,
  rank INTEGER NOT NULL,
  ad_id TEXT NOT NULL,
  score REAL NOT NULL,
  reasons TEXT,                 -- JSON
  page_name TEXT,
  snapshot TEXT,                -- JSON com os dados do anúncio naquele dia
  PRIMARY KEY (date, rank)
);
CREATE INDEX IF NOT EXISTS idx_top_ad ON top_daily(ad_id);

CREATE TABLE IF NOT EXISTS analyses (
  ad_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,           -- JSON {gancho, promessa, cta, ideia}
  model TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transcripts (
  ad_id TEXT PRIMARY KEY,
  text TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favorites (
  ad_id TEXT PRIMARY KEY,
  note TEXT DEFAULT '',
  snapshot TEXT,                -- cópia do anúncio (continua disponível mesmo se sair do ar)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ignored_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  value TEXT NOT NULL UNIQUE,   -- page_id ou nome da página
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  page_id TEXT,
  page_name TEXT,
  count INTEGER NOT NULL,
  ad_ids TEXT,
  created_at TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  UNIQUE(date, page_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  value TEXT,
  expires_at INTEGER
);
`);

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function cacheGet(key) {
  const row = db.prepare('SELECT value, expires_at FROM cache WHERE key = ?').get(key);
  if (!row) return null;
  if (row.expires_at && row.expires_at < Date.now()) {
    db.prepare('DELETE FROM cache WHERE key = ?').run(key);
    return null;
  }
  return JSON.parse(row.value);
}

export function cacheSet(key, value, ttlMs) {
  db.prepare('INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)')
    .run(key, JSON.stringify(value), ttlMs ? Date.now() + ttlMs : null);
}

export function cachePurge() {
  db.prepare('DELETE FROM cache WHERE expires_at IS NOT NULL AND expires_at < ?').run(Date.now());
}
