// Fluxo completo com a API da Meta simulada (sem rede).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/radar-pipe-');
process.env.META_ACCESS_TOKEN = 'TOKEN_FALSO';

let round = 1;
const mk = (id, page, body, days, lang = ['pt']) => ({
  id, page_id: page, page_name: `Pág ${page}`, ad_creative_bodies: [body], ad_creative_link_titles: ['Título'],
  ad_delivery_start_time: new Date(Date.now() - days * 864e5).toISOString(), publisher_platforms: ['facebook'], languages: lang,
});
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('ads_archive')) {
    const country = JSON.parse(new URL(u).searchParams.get('ad_reached_countries'))[0];
    const term = new URL(u).searchParams.get('search_terms');
    let data = [];
    if (term === 'tarot' && country === 'DE') {
      data = [mk('1', 'A', 'Consulta de tarô por WhatsApp', 50), mk('2', 'A', 'Consulta de tarô por WhatsApp', 40), mk('3', 'B', 'Leitura de cartas', 3), mk('9', 'Z', 'Tarot Legung heute', 10, ['de'])];
      if (round === 1) data.push(mk('4', 'C', 'Vai sair do ar', 5));
      if (round === 2) data.push(mk('5', 'D', 'novo um', 0), mk('6', 'D', 'novo dois', 0), mk('7', 'D', 'novo três', 0));
    }
    if (term === 'tarot' && country === 'FR') data = [mk('1', 'A', 'Consulta de tarô por WhatsApp', 50)];
    return new Response(JSON.stringify({ data }), { headers: { 'content-type': 'application/json' } });
  }
  return new Response('<html></html>', { status: 200 });
};

const { setSetting, setState } = await import('../src/config.js');
const { runCollection } = await import('../src/pipeline.js');
const { db } = await import('../src/db.js');
setSetting('keywords', ['tarot']);
setSetting('countries', ['DE', 'FR']);
setSetting('request_pause_ms', 300);
setSetting('ai_enabled', false);
setSetting('transcription_enabled', false);

test('coleta, ranking, saída do ar e alertas', async () => {
  const r1 = await runCollection('manual');
  assert.equal(r1.status, 'ok');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ads').get().n, 4, 'anúncio em alemão filtrado');
  const top = db.prepare('SELECT * FROM top_daily ORDER BY rank').all();
  assert.equal(top[0].ad_id, '1');
  assert.match(JSON.parse(top[0].reasons).why, /2 variações · 2 países/);

  // Segunda rodada "em outro dia": anúncio 4 some, página D lança 3 anúncios.
  round = 2;
  setState('baseline_date', '2000-01-01');
  const r2 = await runCollection('manual');
  assert.equal(r2.status, 'ok');
  assert.equal(db.prepare("SELECT active FROM ads WHERE id = '4'").get().active, 0);
  const alert = db.prepare("SELECT * FROM alerts WHERE page_id = 'D'").get();
  assert.equal(alert.count, 3);
});
