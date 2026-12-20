// Servidor web: API do painel + arquivos estáticos + agendador.
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import {
  getAllSettings, setSetting, setSecret, secretStatus, getState, getSetting, seedIgnoredPages,
  COUNTRIES, NICHES, SECRET_NAMES,
} from './config.js';
import {
  currentRanking, activeAds, presentAd, presentRanked, rowToAd, ignoredList, today,
} from './repo.js';
import { rankAds } from './scoring.js';
import { runCollection, isRunning } from './pipeline.js';
import { analyzeAd } from './ai.js';
import { transcribeAd } from './transcribe.js';
import { buildDigest, sendDigest } from './notify.js';
import { inspectToken, exchangeLongLived } from './meta.js';
import { startScheduler, schedule } from './scheduler.js';
import { log, safeJson, spDateOffset, spNow, daysSince, redact } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

// ---------- segurança ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

app.get('/health', (req, res) => res.json({ ok: true }));

// Gatilho externo opcional (cron-job.org, GitHub Actions…) para hospedagens que "dormem".
app.all('/api/cron/run', (req, res) => {
  const secret = process.env.CRON_SECRET;
  const given = req.get('x-cron-secret') || req.query.key;
  if (!secret || !given || !safeEqual(given, secret)) return res.status(401).json({ error: 'não autorizado' });
  runCollection('externa');
  res.json({ started: true });
});

function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Senha do painel (HTTP Basic). Defina PANEL_PASSWORD no servidor.
app.use((req, res, next) => {
  const pass = process.env.PANEL_PASSWORD;
  if (!pass) return next();
  const [scheme, encoded] = (req.get('authorization') || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const [, given] = Buffer.from(encoded, 'base64').toString().split(/:(.*)/s);
    if (given && safeEqual(given, pass)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Radar de Anuncios", charset="UTF-8"').status(401).send('Senha necessária');
});

app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  log.error(req.path, e.message);
  res.status(500).json({ error: redact(e.message) });
});

const filtersFrom = (q) => ({
  country: COUNTRIES[q.country] ? q.country : undefined,
  format: ['VIDEO', 'VSL', 'FOTO', 'CARROSSEL'].includes(q.format) ? q.format : undefined,
  niche: NICHES[q.niche] ? q.niche : undefined,
});

function yesterdayRanks() {
  const map = new Map();
  for (const r of db.prepare('SELECT ad_id, rank FROM top_daily WHERE date = ?').all(spDateOffset(1))) map.set(r.ad_id, r.rank);
  return map;
}

// ---------- painel ----------
app.get('/api/meta', (req, res) => res.json({ countries: COUNTRIES, niches: Object.fromEntries(Object.entries(NICHES).map(([k, v]) => [k, v.label])) }));

app.get('/api/status', wrap(async (req, res) => {
  const last = db.prepare('SELECT id, kind, run_date, started_at, finished_at, status, ads_found, error FROM runs ORDER BY id DESC LIMIT 1').get();
  const lastOk = db.prepare("SELECT finished_at FROM runs WHERE status IN ('ok','parcial') ORDER BY id DESC LIMIT 1").get();
  const unseenAlerts = db.prepare('SELECT COUNT(*) AS n FROM alerts WHERE seen = 0').get().n;
  const activeCount = db.prepare('SELECT COUNT(*) AS n FROM ads WHERE active = 1').get().n;
  res.json({
    now: spNow(),
    running: isRunning(),
    last_run: last || null,
    last_success_at: lastOk?.finished_at || null,
    schedule,
    token: getState('token_info'),
    meta_token_configured: secretStatus().meta_token.configured,
    unseen_alerts: unseenAlerts,
    active_ads: activeCount,
    baseline_date: getState('baseline_date'),
    digest_error: getState('digest_error'),
  });
}));

app.get('/api/top', wrap(async (req, res) => {
  const prev = yesterdayRanks();
  const hasHistory = prev.size > 0;
  const items = currentRanking(filtersFrom(req.query), 10).map((it, i) => {
    const p = presentRanked(it, i + 1);
    const prevRank = it.variation_ids.map((id) => prev.get(id)).find(Boolean) || null;
    p.prev_rank = prevRank;
    p.movement = !hasHistory ? null : prevRank == null ? 'novo' : prevRank > i + 1 ? 'subiu' : prevRank < i + 1 ? 'caiu' : 'igual';
    return p;
  });
  res.json({ items });
}));

app.get('/api/new', wrap(async (req, res) => {
  const since = Date.now() - 24 * 3600 * 1000;
  const baseline = getState('baseline_date');
  const ads = activeAds(filtersFrom(req.query)).filter((a) => {
    const firstSeen = new Date(a.first_seen_at).getTime() >= since && a.first_seen_date !== baseline;
    const started = a.start_time && new Date(a.start_time).getTime() >= since - 24 * 3600 * 1000;
    return firstSeen || started;
  });
  ads.sort((a, b) => new Date(b.start_time || b.first_seen_at) - new Date(a.start_time || a.first_seen_at));
  res.json({ items: ads.slice(0, 200).map((a) => presentAd(a)), baseline_today: baseline === today() });
}));

app.get('/api/veterans', wrap(async (req, res) => {
  const countries = getSetting('countries') || [];
  const ranked = rankAds(activeAds(filtersFrom(req.query)), { totalCountries: countries.length || 6 }).filter((r) => r.days > 30);
  res.json({ items: ranked.slice(0, 100).map((r, i) => presentRanked(r, i + 1)) });
}));

app.get('/api/pages', wrap(async (req, res) => {
  const ads = activeAds(filtersFrom(req.query));
  const t = today();
  const pages = new Map();
  for (const a of ads) {
    const k = a.page_id || a.page_name;
    if (!pages.has(k)) pages.set(k, { page_id: a.page_id, page_name: a.page_name, ads: 0, new_today: 0, oldest_days: 0, countries: new Set(), formats: {}, niches: new Set(), instagram: a.instagram_handle });
    const p = pages.get(k);
    p.ads++;
    if (a.first_seen_date === t) p.new_today++;
    p.oldest_days = Math.max(p.oldest_days, daysSince(a.start_time || a.first_seen_at));
    a.countries.forEach((c) => p.countries.add(c));
    a.niches.forEach((n) => p.niches.add(n));
    if (a.format) p.formats[a.format] = (p.formats[a.format] || 0) + 1;
    if (!p.instagram && a.instagram_handle) p.instagram = a.instagram_handle;
  }
  const list = [...pages.values()].map((p) => ({
    ...p,
    countries: [...p.countries],
    niches: [...p.niches],
    page_url: p.page_id ? `https://www.facebook.com/${p.page_id}` : null,
    library_url: p.page_id ? `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${p.page_id}` : null,
  })).sort((a, b) => b.ads - a.ads || b.oldest_days - a.oldest_days);
  res.json({ items: list.slice(0, 100) });
}));

app.get('/api/history', wrap(async (req, res) => {
  const days = Math.min(Number(req.query.days) || 30, 365);
  const from = spDateOffset(days);
  const rows = db.prepare('SELECT date, rank, ad_id, score, reasons, page_name, snapshot FROM top_daily WHERE date >= ? ORDER BY date DESC, rank').all(from);
  const ids = [...new Set(rows.map((r) => r.ad_id))];
  const status = new Map();
  for (const id of ids) {
    const a = db.prepare('SELECT active, ended_at FROM ads WHERE id = ?').get(id);
    status.set(id, a ? { active: Boolean(a.active), ended_at: a.ended_at } : { active: false });
  }
  const byDate = {};
  for (const r of rows) {
    (byDate[r.date] ||= []).push({
      rank: r.rank, ad_id: r.ad_id, score: r.score, page_name: r.page_name,
      why: safeJson(r.reasons, {}).why, snapshot: safeJson(r.snapshot, {}), ...status.get(r.ad_id),
    });
  }
  const dates = Object.keys(byDate).sort().reverse();
  // Movimento em relação ao dia anterior salvo.
  dates.forEach((d, i) => {
    const prevDate = dates[i + 1];
    const prevMap = new Map((byDate[prevDate] || []).map((e) => [e.ad_id, e.rank]));
    for (const e of byDate[d]) {
      const p = prevMap.get(e.ad_id);
      e.movement = !prevDate ? null : p == null ? 'entrou' : p > e.rank ? 'subiu' : p < e.rank ? 'caiu' : 'igual';
      e.prev_rank = p ?? null;
    }
    const curIds = new Set(byDate[d].map((e) => e.ad_id));
    byDate[d].left = (byDate[prevDate] || []).filter((e) => !curIds.has(e.ad_id)).map((e) => ({ ad_id: e.ad_id, page_name: e.page_name, prev_rank: e.rank, active: status.get(e.ad_id)?.active }));
  });
  res.json({ dates: dates.map((d) => ({ date: d, entries: byDate[d], left: byDate[d].left })) });
}));

app.get('/api/ad/:id', wrap(async (req, res) => {
  const a = rowToAd(db.prepare('SELECT * FROM ads WHERE id = ?').get(req.params.id));
  if (!a) return res.status(404).json({ error: 'anúncio não encontrado' });
  res.json(presentAd(a));
}));

app.post('/api/ad/:id/analyze', wrap(async (req, res) => {
  const a = rowToAd(db.prepare('SELECT * FROM ads WHERE id = ?').get(req.params.id));
  if (!a) return res.status(404).json({ error: 'anúncio não encontrado' });
  await analyzeAd(a, { force: true });
  res.json(presentAd(a));
}));

app.post('/api/ad/:id/transcribe', wrap(async (req, res) => {
  const a = rowToAd(db.prepare('SELECT * FROM ads WHERE id = ?').get(req.params.id));
  if (!a) return res.status(404).json({ error: 'anúncio não encontrado' });
  if (!a.video_url) return res.status(400).json({ error: 'este anúncio não tem vídeo disponível' });
  await transcribeAd(a, { force: true });
  res.json(presentAd(a));
}));

// ---------- favoritos ----------
app.get('/api/favorites', wrap(async (req, res) => {
  const rows = db.prepare('SELECT * FROM favorites ORDER BY updated_at DESC').all();
  res.json({
    items: rows.map((f) => {
      const a = rowToAd(db.prepare('SELECT * FROM ads WHERE id = ?').get(f.ad_id));
      const base = a ? presentAd(a) : { id: f.ad_id, ...safeJson(f.snapshot, {}), active: false };
      return { ...base, favorite: { note: f.note, created_at: f.created_at } };
    }),
  });
}));

app.post('/api/favorites/:id', wrap(async (req, res) => {
  const a = rowToAd(db.prepare('SELECT * FROM ads WHERE id = ?').get(req.params.id));
  if (!a) return res.status(404).json({ error: 'anúncio não encontrado' });
  const note = String(req.body?.note ?? '').slice(0, 5000);
  const now = new Date().toISOString();
  const snap = presentAd(a);
  delete snap.favorite;
  db.prepare(`INSERT INTO favorites (ad_id, note, snapshot, created_at, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(ad_id) DO UPDATE SET note = excluded.note, snapshot = excluded.snapshot, updated_at = excluded.updated_at`)
    .run(a.id, note, JSON.stringify(snap), now, now);
  res.json({ ok: true });
}));

app.delete('/api/favorites/:id', wrap(async (req, res) => {
  db.prepare('DELETE FROM favorites WHERE ad_id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- páginas ignoradas ----------
app.get('/api/ignored', (req, res) => res.json({ items: ignoredList() }));
app.post('/api/ignored', wrap(async (req, res) => {
  const value = String(req.body?.value || '').trim().slice(0, 200);
  if (!value) return res.status(400).json({ error: 'informe o nome ou ID da página' });
  db.prepare('INSERT OR IGNORE INTO ignored_pages (value, created_at) VALUES (?, ?)').run(value, new Date().toISOString());
  res.json({ items: ignoredList() });
}));
app.delete('/api/ignored/:id', wrap(async (req, res) => {
  db.prepare('DELETE FROM ignored_pages WHERE id = ?').run(Number(req.params.id));
  res.json({ items: ignoredList() });
}));

// ---------- alertas ----------
app.get('/api/alerts', wrap(async (req, res) => {
  const rows = db.prepare('SELECT * FROM alerts ORDER BY date DESC, count DESC LIMIT 100').all();
  res.json({ items: rows.map((r) => ({ ...r, ad_ids: (r.ad_ids || '').split(',').filter(Boolean), seen: Boolean(r.seen) })) });
}));
app.post('/api/alerts/seen', wrap(async (req, res) => {
  db.prepare('UPDATE alerts SET seen = 1').run();
  res.json({ ok: true });
}));

// ---------- registro de execuções ----------
app.get('/api/runs', wrap(async (req, res) => {
  const rows = db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 30').all();
  res.json({ items: rows.map((r) => ({ ...r, log: safeJson(r.log, []) })) });
}));

app.post('/api/run', wrap(async (req, res) => {
  if (isRunning()) return res.json({ started: false, message: 'Já existe uma coleta em andamento.' });
  runCollection('manual');
  res.json({ started: true });
}));

app.get('/api/digest/preview', (req, res) => res.type('text/plain').send(buildDigest()));
app.post('/api/digest/test', wrap(async (req, res) => {
  await sendDigest({ force: true });
  res.json({ ok: true });
}));

// ---------- configurações ----------
app.get('/api/settings', wrap(async (req, res) => {
  res.json({ settings: getAllSettings(), secrets: secretStatus(), token: getState('token_info'), countries: COUNTRIES, cron_secret_set: Boolean(process.env.CRON_SECRET), panel_password_set: Boolean(process.env.PANEL_PASSWORD), smtp_set: Boolean(process.env.SMTP_HOST) });
}));

const EDITABLE = {
  keywords: (v) => (Array.isArray(v) ? v : String(v).split(/\n|,/)).map((s) => String(s).trim()).filter(Boolean).slice(0, 50),
  countries: (v) => (Array.isArray(v) ? v : []).filter((c) => COUNTRIES[c]),
  apify_countries: (v) => (Array.isArray(v) ? v : []).filter((c) => COUNTRIES[c]),
  max_pages_per_query: (v) => Math.min(Math.max(Number(v) || 1, 1), 20),
  request_pause_ms: (v) => Math.min(Math.max(Number(v) || 1000, 300), 10000),
  portuguese_heuristic: Boolean,
  apify_enabled: Boolean,
  apify_actor: (v) => String(v).trim().slice(0, 200),
  apify_max_items: (v) => Math.min(Math.max(Number(v) || 50, 10), 5000),
  apify_input_extra: (v) => { const s = String(v || '').trim(); if (s && safeJson(s) == null) throw new Error('JSON extra do Apify inválido'); return s; },
  ai_enabled: Boolean,
  ai_model: (v) => String(v).trim().slice(0, 80) || 'claude-opus-5-5',
  transcription_enabled: Boolean,
  transcription_model: (v) => String(v).trim().slice(0, 50) || 'scribe_v1',
  digest_channel: (v) => (['nenhum', 'email', 'telegram', 'ambos'].includes(v) ? v : 'nenhum'),
  digest_email_to: (v) => String(v).trim().slice(0, 200),
  telegram_chat_id: (v) => String(v).trim().slice(0, 50),
  alert_threshold: (v) => Math.min(Math.max(Number(v) || 3, 2), 50),
  graph_version: (v) => (/^v\d+\.\d+$/.test(String(v).trim()) ? String(v).trim() : 'v24.0'),
};

app.put('/api/settings', wrap(async (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) {
    if (EDITABLE[k]) setSetting(k, EDITABLE[k](v));
  }
  res.json({ settings: getAllSettings() });
}));

app.put('/api/secrets/:name', wrap(async (req, res) => {
  const { name } = req.params;
  if (!SECRET_NAMES.includes(name)) return res.status(400).json({ error: 'segredo desconhecido' });
  let value = String(req.body?.value || '').trim();
  let note = null;
  if (name === 'meta_token' && value) {
    const info = await inspectToken(value);
    if (info.valid === false) return res.status(400).json({ error: `Token recusado pela Meta: ${info.error || 'inválido'}` });
    // Tenta trocar por um token de longa duração (~60 dias), se o App Secret estiver configurado.
    if (info.days_left != null && info.days_left < 2) {
      try {
        const long = await exchangeLongLived(value);
        if (long) { value = long; note = 'Token trocado automaticamente por um de longa duração (~60 dias).'; }
      } catch (e) { note = e.message; }
    }
  }
  setSecret(name, value);
  const token = name === 'meta_token' && value ? await inspectToken() : getState('token_info');
  res.json({ secrets: secretStatus(), token, note });
}));

app.post('/api/token/check', wrap(async (req, res) => res.json(await inspectToken())));

app.use('/api', (req, res) => res.status(404).json({ error: 'rota não encontrada' }));

// ---------- início ----------
seedIgnoredPages();
const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  log.info(`Radar de Anúncios rodando em http://localhost:${PORT}`);
  if (!process.env.PANEL_PASSWORD) log.warn('PANEL_PASSWORD não definida: o painel está sem senha. Defina antes de publicar.');
  if (process.env.DISABLE_SCHEDULER !== '1') startScheduler();
});
