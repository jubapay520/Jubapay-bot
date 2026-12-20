// Coleta na Meta Ad Library API (endpoint ads_archive) e gestão do token.
import { getSecret, getSetting, setState } from './config.js';
import { fetchRetry, sleep, log, redact } from './util.js';

const FIELDS = [
  'id', 'page_id', 'page_name', 'ad_creation_time', 'ad_delivery_start_time',
  'ad_creative_bodies', 'ad_creative_link_titles', 'ad_creative_link_descriptions',
  'ad_creative_link_captions', 'ad_snapshot_url', 'publisher_platforms', 'languages',
  'eu_total_reach', 'target_ages', 'target_locations', 'beneficiary_payers',
].join(',');

export class MetaError extends Error {
  constructor(message, { code, fatal = false } = {}) {
    super(message);
    this.code = code;
    this.fatal = fatal;
  }
}

const graphBase = () => `https://graph.facebook.com/${getSetting('graph_version')}`;

/** Lê os cabeçalhos de uso da Meta e devolve a % mais alta (0–100). */
function usagePercent(res) {
  let max = 0;
  for (const h of ['x-app-usage', 'x-ad-account-usage', 'x-business-use-case-usage']) {
    const raw = res.headers.get(h);
    if (!raw) continue;
    try {
      const j = JSON.parse(raw);
      const walk = (o) => {
        if (o && typeof o === 'object') {
          for (const [k, v] of Object.entries(o)) {
            if (typeof v === 'number' && /count|time|cputime|usage/i.test(k)) max = Math.max(max, v);
            else walk(v);
          }
        }
      };
      walk(j);
    } catch { /* ignora */ }
  }
  return max;
}

async function graphGet(url, stats) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetchRetry(url, {}, { retries: 2, timeoutMs: 90000 });
    stats.requests++;
    const usage = usagePercent(res);
    const body = await res.json().catch(() => ({}));
    if (body.error) {
      const { code, error_subcode: sub, message } = body.error;
      if (code === 190 || code === 102) {
        throw new MetaError(`Token da Meta inválido ou expirado (${message}). Gere um novo e cole em Configurações.`, { code, fatal: true });
      }
      if (code === 10 || code === 200 || code === 2332004) {
        throw new MetaError(`Sem permissão na Ad Library API (${message}). Confirme sua identidade em facebook.com/ID e aceite os termos da Biblioteca de Anúncios.`, { code, fatal: true });
      }
      // Limites de requisição: espera e tenta de novo.
      if ([4, 17, 32, 613, 80004].includes(code) || sub === 2446079) {
        const wait = 60000 * (attempt + 1);
        log.warn(`Limite de requisições da Meta (código ${code}). Aguardando ${wait / 1000}s…`);
        await sleep(wait);
        continue;
      }
      if (code === 1 || code === 2) { // erro temporário
        await sleep(5000 * (attempt + 1));
        continue;
      }
      throw new MetaError(`Erro da Meta ${code}: ${message}`, { code });
    }
    if (usage >= 80) {
      log.warn(`Uso da API em ${usage}% — pausa de 60s para não estourar o limite.`);
      await sleep(60000);
    }
    return body;
  }
  throw new MetaError('A Meta continuou recusando por limite de requisições. Tente mais tarde.', { code: 613 });
}

/**
 * Busca anúncios ATIVOS de um termo em um país, com paginação por cursor.
 * @returns {Promise<object[]>}
 */
export async function searchAds({ term, country, stats, maxPages }) {
  const token = getSecret('meta_token');
  if (!token) throw new MetaError('Token da Meta não configurado. Vá em Configurações e cole o token.', { fatal: true });
  const pause = Number(getSetting('request_pause_ms')) || 1500;
  const params = new URLSearchParams({
    access_token: token,
    search_terms: term,
    search_type: 'KEYWORD_UNORDERED',
    ad_reached_countries: JSON.stringify([country]),
    ad_active_status: 'ACTIVE',
    ad_type: 'ALL',
    languages: JSON.stringify(['pt']),
    fields: FIELDS,
    limit: '100',
  });
  let url = `${graphBase()}/ads_archive?${params}`;
  const out = [];
  for (let page = 0; page < maxPages && url; page++) {
    const body = await graphGet(url, stats);
    out.push(...(body.data || []));
    url = body.paging?.next || null;
    await sleep(pause);
  }
  return out;
}

/** Informações do token: validade e escopos (usa /debug_token). */
export async function inspectToken(token = getSecret('meta_token')) {
  if (!token) return { configured: false };
  try {
    const url = `${graphBase()}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`;
    const res = await fetchRetry(url, {}, { retries: 1, timeoutMs: 20000 });
    const body = await res.json();
    if (body.error) return { configured: true, valid: false, error: body.error.message };
    const d = body.data || {};
    const expiresAt = d.expires_at ? new Date(d.expires_at * 1000).toISOString() : null; // 0 = não expira
    const daysLeft = d.expires_at ? Math.floor((d.expires_at * 1000 - Date.now()) / 86400000) : null;
    const info = {
      configured: true,
      valid: Boolean(d.is_valid),
      type: d.type,
      app: d.application,
      expires_at: expiresAt,
      days_left: daysLeft,
      never_expires: d.expires_at === 0,
      warning: daysLeft != null && daysLeft <= 7 ? `O token expira em ${daysLeft} dia(s). Gere um novo antes disso.` : null,
      checked_at: new Date().toISOString(),
    };
    setState('token_info', info);
    return info;
  } catch (e) {
    return { configured: true, valid: null, error: redact(e.message) };
  }
}

/**
 * Troca um token de curta duração (1–2h) por um de longa duração (~60 dias).
 * Precisa do App ID (META_APP_ID) e do App Secret (META_APP_SECRET).
 */
export async function exchangeLongLived(shortToken) {
  const appId = process.env.META_APP_ID;
  const secret = getSecret('meta_app_secret');
  if (!appId || !secret) return null;
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token', client_id: appId, client_secret: secret, fb_exchange_token: shortToken,
  });
  const res = await fetchRetry(`${graphBase()}/oauth/access_token?${params}`, {}, { retries: 1 });
  const body = await res.json();
  if (body.error) throw new MetaError(`Não foi possível gerar token de longa duração: ${body.error.message}`);
  return body.access_token;
}

/** Link da Biblioteca de Anúncios sem o token (seguro para o navegador). */
export function publicAdLibraryUrl(adId) {
  return `https://www.facebook.com/ads/library/?id=${adId}`;
}

/**
 * URL do snapshot com token, usada só no servidor para extrair mídia.
 */
export function privateSnapshotUrl(adId) {
  const token = getSecret('meta_token');
  if (!token) return null;
  return `https://www.facebook.com/ads/archive/render_ad/?id=${adId}&access_token=${encodeURIComponent(token)}`;
}
