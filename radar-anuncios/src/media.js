// Extração de mídia do anúncio (imagem/vídeo, formato, CTA, Instagram) a partir do snapshot
// da Biblioteca de Anúncios, e medição da duração de vídeos (para o selo VSL > 60s).
import { spawn } from 'node:child_process';
import { privateSnapshotUrl } from './meta.js';
import { fetchRetry, log } from './util.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

function jsonString(raw) {
  try { return JSON.parse(`"${raw}"`); } catch { return raw.replace(/\\\//g, '/'); }
}

function grab(html, key) {
  const re = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`);
  const m = re.exec(html);
  return m ? jsonString(m[1]) : null;
}

function count(html, key) {
  return (html.match(new RegExp(`"${key}"\\s*:`, 'g')) || []).length;
}

/** Lê o HTML do snapshot e procura os dados de mídia embutidos. Best effort: se a Meta mudar o HTML, volta null. */
export async function parseSnapshot(adId) {
  const url = privateSnapshotUrl(adId);
  if (!url) return null;
  try {
    const res = await fetchRetry(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9' } }, { retries: 1, timeoutMs: 30000 });
    if (!res.ok) return null;
    const html = await res.text();
    const display = (grab(html, 'display_format') || '').toUpperCase();
    const video = grab(html, 'video_hd_url') || grab(html, 'video_sd_url');
    let image = grab(html, 'original_image_url') || grab(html, 'resized_image_url') || grab(html, 'video_preview_image_url');
    if (!image) {
      const m = /<img[^>]+src="(https:\/\/[^"]*(?:scontent|fbcdn)[^"]+)"/i.exec(html);
      if (m) image = m[1].replace(/&amp;/g, '&');
    }
    const videoTag = !video && /<video[^>]+src="([^"]+)"/i.exec(html);
    const cards = count(html, 'link_url') > 2 && count(html, 'original_image_url') > 1;
    let format = null;
    if (display.includes('CAROUSEL') || display === 'DPA' || cards) format = 'CARROSSEL';
    else if (display.includes('VIDEO') || video || videoTag) format = 'VIDEO';
    else if (display.includes('IMAGE') || image) format = 'FOTO';
    const ig = grab(html, 'instagram_actor_name') || grab(html, 'instagram_handle');
    return {
      format,
      video_url: video || (videoTag ? videoTag[1].replace(/&amp;/g, '&') : null),
      image_url: image,
      cta_text: grab(html, 'cta_text'),
      link_url: grab(html, 'link_url'),
      instagram_handle: ig,
    };
  } catch (e) {
    log.warn(`Snapshot do anúncio ${adId} não pôde ser lido: ${e.message}`);
    return null;
  }
}

// ---------- duração do vídeo ----------
let ffprobeOk;
function hasFfprobe() {
  if (ffprobeOk !== undefined) return Promise.resolve(ffprobeOk);
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-version']);
    p.on('error', () => resolve((ffprobeOk = false)));
    p.on('close', (code) => resolve((ffprobeOk = code === 0)));
  });
}

function ffprobeDuration(url) {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', url]);
    let out = '';
    const t = setTimeout(() => p.kill('SIGKILL'), 30000);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => { clearTimeout(t); resolve(null); });
    p.on('close', () => { clearTimeout(t); const n = parseFloat(out); resolve(Number.isFinite(n) ? n : null); });
  });
}

/** Procura o átomo "mvhd" de um MP4 e calcula a duração (sem baixar o vídeo inteiro). */
export function mvhdDuration(buf) {
  const idx = buf.indexOf('mvhd');
  if (idx < 0 || idx + 28 > buf.length) return null;
  const version = buf[idx + 4];
  try {
    if (version === 1) {
      const timescale = buf.readUInt32BE(idx + 24);
      const duration = Number(buf.readBigUInt64BE(idx + 28));
      return timescale ? duration / timescale : null;
    }
    const timescale = buf.readUInt32BE(idx + 16);
    const duration = buf.readUInt32BE(idx + 20);
    return timescale ? duration / timescale : null;
  } catch {
    return null;
  }
}

async function rangeBytes(url, range) {
  const res = await fetchRetry(url, { headers: { Range: range, 'User-Agent': UA } }, { retries: 1, timeoutMs: 30000 });
  if (!res.ok && res.status !== 206) return null;
  return Buffer.from(await res.arrayBuffer());
}

export async function videoDuration(url) {
  if (!url) return null;
  if (await hasFfprobe()) {
    const d = await ffprobeDuration(url);
    if (d) return d;
  }
  try {
    const head = await rangeBytes(url, 'bytes=0-1048575');
    let d = head && mvhdDuration(head);
    if (!d) {
      const tail = await rangeBytes(url, 'bytes=-1048576');
      d = tail && mvhdDuration(tail);
    }
    return d || null;
  } catch {
    return null;
  }
}

/** Formato final exibido no cartão: VSL quando o vídeo passa de 60s. */
export function finalFormat(format, duration) {
  if (format === 'VIDEO' && duration && duration > 60) return 'VSL';
  return format;
}
