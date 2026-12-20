import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.DATA_DIR = (await import('node:fs')).mkdtempSync('/tmp/radar-test-');
const { rankAds, fingerprint } = await import('../src/scoring.js');
const { mvhdDuration, finalFormat } = await import('../src/media.js');
const { looksPortuguese, detectNiches } = await import('../src/repo.js');
const { spNow, stripToken } = await import('../src/util.js');

const ad = (o) => ({ id: o.id, page_id: o.page || 'p1', page_name: 'X', fingerprint: o.fp || 'a', start_time: new Date(Date.now() - o.days * 864e5).toISOString(), countries: o.c || ['DE'], eu_total_reach: o.reach ?? null, first_seen_at: new Date().toISOString() });

test('veterano com variações vence anúncio novo', () => {
  const r = rankAds([ad({ id: '1', days: 47, fp: 'a' }), ad({ id: '2', days: 40, fp: 'a' }), ad({ id: '3', days: 2, page: 'p2', fp: 'b' })]);
  assert.equal(r[0].ad.id, '1');
  assert.equal(r[0].variations, 2);
  assert.match(r[0].why, /no ar há 47 dias · 2 variações/);
  assert.ok(r[0].score > r[1].score);
});

test('alcance e países somam pontos', () => {
  const [a] = rankAds([ad({ id: '1', days: 10, reach: 120000, c: ['DE', 'FR', 'BE'] })]);
  assert.match(a.why, /alcance 120 mil · 3 países/);
  assert.ok(a.breakdown.alcance > 0 && a.breakdown.paises > 0);
});

test('impressão digital ignora acentos e links', () => {
  assert.equal(fingerprint({ bodies: ['Consulta de Tarô agora! https://x.com/a'] }), fingerprint({ bodies: ['consulta de taro agora'] }));
});

test('duração MP4 pelo átomo mvhd', () => {
  const b = Buffer.alloc(40); b.write('mvhd', 4); b.writeUInt32BE(1000, 4 + 16); b.writeUInt32BE(75000, 4 + 20);
  assert.equal(mvhdDuration(b), 75);
  assert.equal(finalFormat('VIDEO', 75), 'VSL');
  assert.equal(finalFormat('VIDEO', 30), 'VIDEO');
});

test('detecção de português e nichos', () => {
  assert.ok(looksPortuguese('Você quer saber se ele ainda pensa em você? Faça sua consulta agora pelo WhatsApp'));
  assert.ok(!looksPortuguese('Möchten Sie wissen, was die Zukunft bringt?'));
  assert.deepEqual(detectNiches('Amarração amorosa e leitura de tarô').sort(), ['amarracao', 'taro']);
});

test('fuso de Brasília e remoção de token', () => {
  assert.match(spNow(new Date('2026-12-20T13:00:00Z')).hhmm, /^10:00$/);
  assert.equal(stripToken('https://a.com/x?id=1&access_token=SEGREDO'), 'https://a.com/x?id=1');
});
