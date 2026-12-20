// Dados FICTÍCIOS só para ver o painel funcionando sem token (npm run demo).
// Use DATA_DIR=./data-demo para não misturar com os dados reais.
import { db } from '../src/db.js';
import { upsertAd, rowToAd } from '../src/repo.js';
import { rankAds } from '../src/scoring.js';
import { setState, seedIgnoredPages } from '../src/config.js';
import { spNow, spDateOffset } from '../src/util.js';

seedIgnoredPages();
const today = spNow().date;
const now = new Date();
const daysAgo = (d) => new Date(now.getTime() - d * 86400000).toISOString();
const textos = [
  'Você sente que ele se afastou e não sabe o porquê? 🔮 Faça agora sua leitura de tarô e descubra o que o futuro reserva para o seu amor. Atendimento em português para quem mora na Europa.',
  'Consulta espiritual com hora marcada pelo WhatsApp. Respostas claras sobre amor, trabalho e caminhos. Mais de 15 anos de experiência.',
  'Leitura de cartas ao vivo: pergunte o que quiser. Primeira pergunta por apenas 9,90€.',
  'Está difícil esquecer? Descubra se essa pessoa ainda pensa em você. Tiragem completa do baralho cigano.',
  'Brasileira na Suíça? Atendimento sensitivo em português, discreto e acolhedor. Agende sua consulta.',
];
const formatos = ['VIDEO', 'FOTO', 'CARROSSEL', 'VSL', 'FOTO'];
const paises = ['DE', 'FR', 'LU', 'BE', 'CH', 'GB'];
let n = 1000;
for (let p = 0; p < 8; p++) {
  const variacoes = [6, 4, 3, 1, 2, 1, 1, 1][p];
  for (let v = 0; v < variacoes; v++) {
    const id = String(n++);
    const start = [62, 47, 35, 20, 12, 5, 2, 0][p] + (v % 3);
    upsertAd({
      id, page_id: `90000${p}`, page_name: `Página Exemplo ${p + 1}`,
      ad_creative_bodies: [textos[p % textos.length]],
      ad_creative_link_titles: ['Agende sua consulta'],
      ad_creative_link_descriptions: ['Atendimento em português'],
      ad_delivery_start_time: daysAgo(start),
      publisher_platforms: ['facebook', 'instagram', ...(p % 2 ? ['messenger'] : [])],
      languages: ['pt'],
      eu_total_reach: [120000, 54000, 18000, null, 7000, 3000, null, 800][p],
      target_ages: ['25', '65+'],
      beneficiary_payers: [{ payer: `Exemplo Ltda ${p + 1}`, beneficiary: `Página Exemplo ${p + 1}` }],
      _media: { format: formatos[p % formatos.length], cta_text: ['Enviar mensagem', 'Saiba mais', 'Agendar'][p % 3], image_url: `https://picsum.photos/seed/radar${p}/600/600` },
    }, { country: paises[(p + v) % paises.length], keyword: ['tarot', 'sensitiva', 'amarração', 'espírita'][p % 4], nowIso: now.toISOString(), today });
    upsertAd({ id, page_id: `90000${p}`, page_name: `Página Exemplo ${p + 1}`, ad_creative_bodies: [textos[p % textos.length]], ad_creative_link_titles: ['Agende sua consulta'], languages: ['pt'] },
      { country: paises[(p + v + 1) % paises.length], keyword: null, nowIso: now.toISOString(), today });
  }
}
db.prepare("UPDATE ads SET media_checked_at = ?, video_duration = CASE format WHEN 'VSL' THEN 184 WHEN 'VIDEO' THEN 28 ELSE NULL END").run(now.toISOString());
setState('baseline_date', spDateOffset(3));
const ranked = rankAds(db.prepare('SELECT * FROM ads WHERE active = 1').all().map(rowToAd));
db.prepare('DELETE FROM top_daily WHERE date = ?').run(spDateOffset(1));
[...ranked].reverse().slice(0, 10).forEach((r, i) => db.prepare('INSERT INTO top_daily (date, rank, ad_id, score, reasons, page_name, snapshot) VALUES (?,?,?,?,?,?,?)')
  .run(spDateOffset(1), i + 1, r.ad.id, r.score, JSON.stringify({ why: r.why }), r.ad.page_name, '{}'));
db.prepare("INSERT INTO runs (kind, run_date, started_at, finished_at, status, ads_found, requests, log) VALUES ('demo', ?, ?, ?, 'ok', ?, 0, '[\"dados fictícios de demonstração\"]')")
  .run(today, now.toISOString(), now.toISOString(), ranked.length);
db.prepare("INSERT OR IGNORE INTO alerts (date, page_id, page_name, count, ad_ids, created_at) VALUES (?, '900000', 'Página Exemplo 1', 4, '', ?)").run(today, now.toISOString());
console.log(`Demo pronta: ${ranked.length} criativos fictícios. Rode: DATA_DIR=./data-demo npm start`);
