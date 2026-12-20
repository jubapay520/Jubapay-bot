// Transcrição automática dos primeiros 30s dos vídeos/VSL (ElevenLabs Speech-to-Text).
// Com ffmpeg instalado, corta só os 30s iniciais (mais rápido e barato); sem ffmpeg,
// envia o vídeo e usa apenas as palavras com tempo < 30s.
import { spawn } from 'node:child_process';
import { db } from './db.js';
import { getSecret, getSetting } from './config.js';
import { fetchRetry, log } from './util.js';

const MAX_BYTES = 80 * 1024 * 1024;

function cutFirst30s(url) {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-t', '30', '-i', url, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', '-f', 'mp3', 'pipe:1']);
    const chunks = [];
    const t = setTimeout(() => p.kill('SIGKILL'), 90000);
    p.stdout.on('data', (d) => chunks.push(d));
    p.on('error', () => { clearTimeout(t); resolve(null); });
    p.on('close', (code) => { clearTimeout(t); resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null); });
  });
}

async function downloadVideo(url) {
  const res = await fetchRetry(url, {}, { retries: 1, timeoutMs: 120000 });
  if (!res.ok) throw new Error(`download do vídeo falhou (${res.status})`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('vídeo grande demais para transcrever sem ffmpeg');
  return Buffer.from(await res.arrayBuffer());
}

export async function transcribeAd(ad, { force = false } = {}) {
  if (!ad.video_url) return null;
  if (!force) {
    const row = db.prepare('SELECT text FROM transcripts WHERE ad_id = ?').get(ad.id);
    if (row?.text) return row.text;
  }
  const key = getSecret('elevenlabs_key');
  if (!key) throw new Error('Chave da ElevenLabs (ELEVENLABS_API_KEY) não configurada.');

  let audio = await cutFirst30s(ad.video_url);
  let filename = 'inicio.mp3';
  let mime = 'audio/mpeg';
  let trimmed = Boolean(audio);
  if (!audio) {
    audio = await downloadVideo(ad.video_url);
    filename = 'video.mp4';
    mime = 'video/mp4';
  }

  const form = new FormData();
  form.append('model_id', getSetting('transcription_model') || 'scribe_v1');
  form.append('language_code', 'por');
  form.append('file', new Blob([audio], { type: mime }), filename);
  const res = await fetchRetry('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST', headers: { 'xi-api-key': key }, body: form,
  }, { retries: 2, timeoutMs: 180000 });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${JSON.stringify(body.detail || body).slice(0, 200)}`);

  let text = body.text || '';
  if (!trimmed && Array.isArray(body.words)) {
    text = body.words.filter((w) => (w.start ?? 0) < 30).map((w) => w.text).join('').replace(/\s+/g, ' ').trim();
  }
  db.prepare('INSERT OR REPLACE INTO transcripts (ad_id, text, error, created_at) VALUES (?, ?, NULL, ?)')
    .run(ad.id, text, new Date().toISOString());
  return text;
}

export async function transcribeMany(ads, onLog) {
  if (!getSetting('transcription_enabled')) return;
  const videos = ads.filter((a) => a.video_url);
  if (!videos.length) return;
  if (!getSecret('elevenlabs_key')) { onLog?.('Transcrição pulada: ELEVENLABS_API_KEY não configurada.'); return; }
  let n = 0;
  for (const ad of videos) {
    try {
      const had = db.prepare('SELECT text FROM transcripts WHERE ad_id = ? AND text IS NOT NULL').get(ad.id);
      if (had) continue;
      await transcribeAd(ad);
      n++;
    } catch (e) {
      log.warn(`Transcrição falhou para ${ad.id}: ${e.message}`);
      db.prepare('INSERT OR REPLACE INTO transcripts (ad_id, text, error, created_at) VALUES (?, NULL, ?, ?)')
        .run(ad.id, e.message, new Date().toISOString());
    }
  }
  onLog?.(`Transcrição: ${n} vídeo(s) transcrito(s).`);
}
