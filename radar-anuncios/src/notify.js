// Resumo diário (10:05) por e-mail e/ou Telegram: Top 3 + novos + quem saiu do ar + alertas.
import nodemailer from 'nodemailer';
import { db } from './db.js';
import { getSecret, getSetting, getState, setState } from './config.js';
import { fetchRetry, safeJson, spDateOffset, spNow } from './util.js';

export function buildDigest(date = spNow().date) {
  const top = db.prepare('SELECT * FROM top_daily WHERE date = ? ORDER BY rank LIMIT 3').all(date);
  const newAds = db.prepare('SELECT id, page_name FROM ads WHERE first_seen_date = ? AND active = 1').all(date);
  const ended = db.prepare("SELECT id, page_name FROM ads WHERE active = 0 AND substr(ended_at, 1, 10) >= ?").all(spDateOffset(1));
  const yesterdayTop = db.prepare('SELECT ad_id, page_name, rank FROM top_daily WHERE date = ?').all(spDateOffset(1));
  const todayIds = new Set(db.prepare('SELECT ad_id FROM top_daily WHERE date = ?').all(date).map((r) => r.ad_id));
  const leftTop = yesterdayTop.filter((r) => !todayIds.has(r.ad_id));
  const alerts = db.prepare('SELECT page_name, count FROM alerts WHERE date = ?').all(date);

  const newByPage = {};
  for (const a of newAds) newByPage[a.page_name || '—'] = (newByPage[a.page_name || '—'] || 0) + 1;
  const panelUrl = process.env.PUBLIC_URL || '';

  const lines = [`🔮 Radar de Anúncios — ${date.split('-').reverse().join('/')}`, ''];
  lines.push('🏆 Top 3 do dia');
  if (!top.length) lines.push('  (sem dados hoje)');
  for (const t of top) {
    const snap = safeJson(t.snapshot, {});
    lines.push(`  ${t.rank}. ${t.page_name || '—'} — ${t.score} pts`);
    lines.push(`     ${safeJson(t.reasons, {}).why || ''}`);
    if (snap.body) lines.push(`     “${snap.body.slice(0, 110).replace(/\s+/g, ' ')}${snap.body.length > 110 ? '…' : ''}”`);
    lines.push(`     https://www.facebook.com/ads/library/?id=${t.ad_id}`);
  }
  lines.push('', `🆕 Anúncios novos hoje: ${newAds.length}`);
  for (const [p, n] of Object.entries(newByPage).sort((a, b) => b[1] - a[1]).slice(0, 8)) lines.push(`  • ${p}: ${n}`);
  lines.push('', `📉 Saíram do ar desde ontem: ${ended.length}`);
  const endedByPage = {};
  for (const a of ended) endedByPage[a.page_name || '—'] = (endedByPage[a.page_name || '—'] || 0) + 1;
  for (const [p, n] of Object.entries(endedByPage).sort((a, b) => b[1] - a[1]).slice(0, 8)) lines.push(`  • ${p}: ${n}`);
  if (leftTop.length) {
    lines.push('', '↘️ Saíram do Top 10');
    for (const r of leftTop.slice(0, 5)) lines.push(`  • ${r.page_name || '—'} (era #${r.rank} ontem)`);
  }
  if (alerts.length) {
    lines.push('', '🚨 Alertas (3+ anúncios novos no mesmo dia)');
    for (const a of alerts) lines.push(`  • ${a.page_name}: ${a.count} anúncios novos`);
  }
  if (panelUrl) lines.push('', `Abrir painel: ${panelUrl}`);
  return lines.join('\n');
}

async function sendTelegram(text) {
  const token = getSecret('telegram_bot_token');
  const chat = getSetting('telegram_chat_id');
  if (!token || !chat) throw new Error('Telegram: configure TELEGRAM_BOT_TOKEN e o Chat ID.');
  const res = await fetchRetry(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
  }, { retries: 2 });
  const body = await res.json();
  if (!body.ok) throw new Error(`Telegram: ${body.description}`);
}

async function sendEmail(text, date) {
  const to = getSetting('digest_email_to');
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (!to || !SMTP_HOST) throw new Error('E-mail: configure SMTP_HOST/SMTP_USER/SMTP_PASS e o destinatário.');
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(SMTP_PORT || 587), secure: Number(SMTP_PORT) === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
  await transport.sendMail({
    from: SMTP_FROM || SMTP_USER, to,
    subject: `Radar de Anúncios — Top 3 de ${date.split('-').reverse().join('/')}`,
    text,
  });
}

/** Envia o resumo do dia (uma vez por data, a não ser que force=true). */
export async function sendDigest({ force = false } = {}) {
  const date = spNow().date;
  const channel = getSetting('digest_channel');
  if (channel === 'nenhum') return { skipped: 'canal desativado' };
  if (!force && getState('digest_sent') === date) return { skipped: 'já enviado hoje' };
  const text = buildDigest(date);
  const errors = [];
  if (channel === 'telegram' || channel === 'ambos') await sendTelegram(text).catch((e) => errors.push(e.message));
  if (channel === 'email' || channel === 'ambos') await sendEmail(text, date).catch((e) => errors.push(e.message));
  if (errors.length) throw new Error(errors.join(' | '));
  setState('digest_sent', date);
  return { sent: true };
}
