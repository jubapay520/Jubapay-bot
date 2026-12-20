// Utilitários gerais: fuso horário de Brasília, pausas, fetch com nova tentativa e log.
export const TZ = 'America/Sao_Paulo';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Partes da data/hora atual no fuso de Brasília. */
export function spNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(hour),
    minute: Number(get('minute')),
    hhmm: `${hour}:${get('minute')}`,
  };
}

/** Data (YYYY-MM-DD) de Brasília, N dias antes de hoje. */
export function spDateOffset(days, from = new Date()) {
  return spNow(new Date(from.getTime() - days * 86400000)).date;
}

export function daysSince(isoOrDate, now = new Date()) {
  if (!isoOrDate) return 0;
  const t = new Date(isoOrDate).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now.getTime() - t) / 86400000));
}

export function formatPtNumber(n) {
  if (n == null) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} mi`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} mil`;
  return String(n);
}

export function safeJson(text, fallback = null) {
  if (text == null || text === '') return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}

/** Remove acentos e baixa a caixa — usado em comparações e impressões digitais de texto. */
export function normalize(text = '') {
  return String(text)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove o access_token de URLs antes de enviar ao navegador ou registrar em log. */
export function stripToken(url) {
  if (!url) return url;
  return String(url).replace(/([?&])access_token=[^&]*/g, '$1').replace(/[?&]$/, '').replace('?&', '?');
}

export function redact(text) {
  return String(text ?? '').replace(/access_token=[^&\s"]+/g, 'access_token=***');
}

export const log = {
  info: (...a) => console.log(new Date().toISOString(), '[info]', ...a.map(redact)),
  warn: (...a) => console.warn(new Date().toISOString(), '[aviso]', ...a.map(redact)),
  error: (...a) => console.error(new Date().toISOString(), '[erro]', ...a.map(redact)),
};

/**
 * fetch com timeout e nova tentativa exponencial para erros de rede e 429/5xx.
 */
export async function fetchRetry(url, opts = {}, { retries = 3, timeoutMs = 60000, baseDelay = 2000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      clearTimeout(timer);
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const ra = Number(res.headers.get('retry-after'));
        await sleep(ra > 0 ? ra * 1000 : baseDelay * 2 ** attempt);
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) await sleep(baseDelay * 2 ** attempt);
    }
  }
  throw lastErr ?? new Error('Falha de rede');
}
