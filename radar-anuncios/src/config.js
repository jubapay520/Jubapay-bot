// Configurações e segredos. Segredos ficam SÓ no servidor: variáveis de ambiente têm prioridade;
// o que for colado na tela de Configurações vai para o banco (criptografado se SECRET_KEY existir)
// e nunca é devolvido ao navegador — apenas "configurado: sim/não" e os 4 últimos caracteres.
import crypto from 'node:crypto';
import { db } from './db.js';

export const DEFAULT_KEYWORDS = [
  'taróloga', 'tarot', 'tarô', 'sensitiva', 'vidente', 'espírita', 'mãe de santo',
  'amarração', 'trabalho espiritual', 'leitura de cartas', 'consulta espiritual',
  'astróloga', 'casos amorosos', 'trazer a pessoa amada',
];

export const COUNTRIES = {
  CH: 'Suíça', DE: 'Alemanha', LU: 'Luxemburgo', FR: 'França', GB: 'Reino Unido', BE: 'Bélgica',
};

export const NICHES = {
  taro: { label: 'Tarô', terms: ['tarot', 'taro', 'tarologa', 'tarologo', 'leitura de cartas', 'cartas', 'baralho cigano', 'astrologa', 'astrologia', 'mapa astral'] },
  sensitiva: { label: 'Sensitiva', terms: ['sensitiva', 'vidente', 'consulta espiritual', 'mediunidade', 'medium', 'clarividente', 'vidência', 'videncia'] },
  espirita: { label: 'Espírita', terms: ['espirita', 'mae de santo', 'pai de santo', 'trabalho espiritual', 'umbanda', 'candomble', 'orixa', 'macumba', 'limpeza espiritual', 'despacho'] },
  amarracao: { label: 'Amarração', terms: ['amarracao', 'casos amorosos', 'trazer a pessoa amada', 'pessoa amada', 'adocamento', 'adoçamento', 'volta do amor', 'reconquista', 'trazer de volta'] },
};

const DEFAULTS = {
  keywords: DEFAULT_KEYWORDS,
  countries: ['CH', 'DE', 'LU', 'FR', 'GB', 'BE'],
  graph_version: process.env.META_GRAPH_VERSION || 'v24.0',
  max_pages_per_query: 5,          // páginas de 100 resultados por palavra-chave/país
  request_pause_ms: 1500,          // pausa entre chamadas à API da Meta
  portuguese_heuristic: true,      // aceitar anúncios sem campo "languages" se o texto parecer português
  apify_enabled: false,
  apify_countries: ['CH', 'GB'],
  apify_actor: 'curious_coder~facebook-ads-library-scraper',
  apify_max_items: 200,
  apify_input_extra: '',
  ai_enabled: true,
  ai_model: 'claude-opus-5-5',
  transcription_enabled: true,
  transcription_model: 'scribe_v1',
  digest_channel: 'nenhum',        // nenhum | email | telegram | ambos
  digest_email_to: '',
  telegram_chat_id: '',
  alert_threshold: 3,
  ignore_seeded: false,
};

const SECRETS = {
  meta_token: 'META_ACCESS_TOKEN',
  meta_app_secret: 'META_APP_SECRET',
  apify_token: 'APIFY_TOKEN',
  anthropic_key: 'ANTHROPIC_API_KEY',
  elevenlabs_key: 'ELEVENLABS_API_KEY',
  telegram_bot_token: 'TELEGRAM_BOT_TOKEN',
};

export const SECRET_NAMES = Object.keys(SECRETS);

// ---------- criptografia opcional ----------
function key() {
  const k = process.env.SECRET_KEY;
  return k ? crypto.createHash('sha256').update(k).digest() : null;
}
function encrypt(text) {
  const k = key();
  if (!k) return `plain:${text}`;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `gcm:${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')}`;
}
function decrypt(stored) {
  if (!stored) return null;
  if (stored.startsWith('plain:')) return stored.slice(6);
  if (stored.startsWith('gcm:')) {
    const k = key();
    if (!k) return null;
    const buf = Buffer.from(stored.slice(4), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', k, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    try {
      return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
  return null;
}

// ---------- configurações comuns ----------
export function getSetting(name) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`cfg:${name}`);
  if (row) {
    try { return JSON.parse(row.value); } catch { return row.value; }
  }
  return DEFAULTS[name];
}

export function setSetting(name, value) {
  if (!(name in DEFAULTS)) throw new Error(`Configuração desconhecida: ${name}`);
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(`cfg:${name}`, JSON.stringify(value));
}

export function getAllSettings() {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = getSetting(k);
  return out;
}

// ---------- segredos ----------
export function getSecret(name) {
  const env = SECRETS[name] && process.env[SECRETS[name]];
  if (env) return env.trim();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`secret:${name}`);
  return row ? decrypt(row.value) : null;
}

export function setSecret(name, value) {
  if (!SECRETS[name]) throw new Error(`Segredo desconhecido: ${name}`);
  if (!value) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(`secret:${name}`);
    return;
  }
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(`secret:${name}`, encrypt(String(value).trim()));
}

/** Situação dos segredos para a tela — nunca o valor. */
export function secretStatus() {
  const out = {};
  for (const [name, envName] of Object.entries(SECRETS)) {
    const fromEnv = Boolean(process.env[envName]);
    const v = getSecret(name);
    out[name] = {
      configured: Boolean(v),
      source: fromEnv ? 'variável de ambiente' : v ? 'painel' : null,
      last4: v ? `…${v.slice(-4)}` : null,
      env: envName,
    };
  }
  return out;
}

// ---------- estado (metadados livres) ----------
export function getState(name) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`state:${name}`);
  return row ? JSON.parse(row.value) : null;
}
export function setState(name, value) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(`state:${name}`, JSON.stringify(value));
}

/** Na primeira execução, já coloca a página da cliente na lista de ignorados. */
export function seedIgnoredPages() {
  if (getSetting('ignore_seeded')) return;
  const defaults = (process.env.IGNORE_PAGES || 'Sensitiva Valentina').split(',').map((s) => s.trim()).filter(Boolean);
  for (const v of defaults) {
    db.prepare('INSERT OR IGNORE INTO ignored_pages (value, created_at) VALUES (?, ?)').run(v, new Date().toISOString());
  }
  setSetting('ignore_seeded', true);
}
