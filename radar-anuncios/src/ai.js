// Análise com IA (Claude) de cada anúncio do Top 10: gancho, promessa, CTA e uma ideia própria.
import Anthropic from '@anthropic-ai/sdk';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { db } from './db.js';
import { getSecret, getSetting } from './config.js';
import { getTranscript } from './repo.js';
import { log } from './util.js';

const SCHEMA = {
  type: 'object',
  properties: {
    gancho: { type: 'string', description: 'O gancho dos primeiros 3 segundos (1 linha).' },
    promessa: { type: 'string', description: 'A promessa principal do anúncio (1 linha).' },
    cta: { type: 'string', description: 'A chamada para ação usada (1 linha).' },
    ideia: { type: 'string', description: 'Ideia de versão própria para a Sensitiva Valentina, sem copiar (1–2 linhas).' },
  },
  required: ['gancho', 'promessa', 'cta', 'ideia'],
  additionalProperties: false,
};

const SYSTEM = `Você é um estrategista de tráfego pago experiente no nicho de tarô, espiritualidade e consultas sensitivas.
Analisa anúncios de concorrentes para INSPIRAÇÃO — nunca para cópia.
O cliente é uma sensitiva/taróloga que atende portugueses e brasileiros que moram na Europa.
Responda em português do Brasil, frases curtas e diretas, uma linha por campo.
Na "ideia", proponha um ângulo próprio e ético (sem promessas garantidas de resultado, sem medo ou culpa),
que respeite as políticas de publicidade da Meta para serviços espirituais.`;

function client() {
  const key = getSecret('anthropic_key');
  return key ? new Anthropic({ apiKey: key }) : null;
}

function describe(ad, transcript) {
  const lines = [
    `Página: ${ad.page_name || '—'}`,
    `Formato: ${ad.format || 'desconhecido'}${ad.video_duration ? ` (${Math.round(ad.video_duration)}s)` : ''}`,
    `Título: ${ad.titles?.[0] || '—'}`,
    `Descrição: ${ad.descriptions?.[0] || '—'}`,
    `Chamada para ação (botão): ${ad.cta_text || '—'}`,
    `Texto do anúncio:\n${ad.bodies?.[0] || '—'}`,
  ];
  if (transcript) lines.push(`Transcrição dos primeiros 30s do vídeo:\n${transcript}`);
  return lines.join('\n');
}

/** Gera (ou devolve do cache) a análise de um anúncio. */
export async function analyzeAd(ad, { force = false } = {}) {
  if (!force) {
    const cached = db.prepare('SELECT ad_id FROM analyses WHERE ad_id = ?').get(ad.id);
    if (cached) return { cached: true };
  }
  const c = client();
  if (!c) throw new Error('Chave da Anthropic (ANTHROPIC_API_KEY) não configurada.');
  const model = getSetting('ai_model') || 'claude-opus-5-5';
  const transcript = getTranscript(ad.id)?.text;

  const content = [];
  if (ad.image_url) content.push({ type: 'image', source: { type: 'url', url: ad.image_url } });
  content.push({ type: 'text', text: `Analise este anúncio em 3 linhas + 1 ideia:\n\n${describe(ad, transcript)}` });

  const request = (withImage) => c.beta.messages.parse({
    model,
    max_tokens: 4000,
    system: SYSTEM,
    output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(SCHEMA) },
    // Se o modelo principal recusar, a API tenta automaticamente um modelo alternativo.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: [{ role: 'user', content: withImage ? content : content.filter((b) => b.type === 'text') }],
  });

  let msg;
  try {
    msg = await request(Boolean(ad.image_url));
  } catch (e) {
    // URLs de imagem do CDN do Facebook expiram; tenta de novo só com o texto.
    if (ad.image_url && e instanceof Anthropic.BadRequestError) msg = await request(false);
    else throw e;
  }
  if (msg.stop_reason === 'refusal') throw new Error('A IA recusou analisar este anúncio.');
  const data = msg.parsed_output;
  if (!data) throw new Error('Resposta da IA sem conteúdo estruturado.');
  db.prepare('INSERT OR REPLACE INTO analyses (ad_id, data, model, created_at) VALUES (?, ?, ?, ?)')
    .run(ad.id, JSON.stringify(data), msg.model || model, new Date().toISOString());
  return { cached: false, data };
}

export async function analyzeMany(ads, onLog) {
  if (!getSetting('ai_enabled')) return;
  if (!getSecret('anthropic_key')) { onLog?.('Análise com IA pulada: ANTHROPIC_API_KEY não configurada.'); return; }
  let done = 0;
  for (const ad of ads) {
    try {
      const r = await analyzeAd(ad);
      if (!r.cached) done++;
    } catch (e) {
      log.warn(`Análise IA falhou para ${ad.id}: ${e.message}`);
      onLog?.(`IA: falha no anúncio ${ad.id} (${e.message})`);
    }
  }
  onLog?.(`IA: ${done} análise(s) nova(s).`);
}
