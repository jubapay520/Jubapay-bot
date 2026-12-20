// Pontuação "Top 10". A Meta não divulga cliques, então usamos sinais públicos:
//  • dias no ar (peso maior; 30+ dias = forte sinal de lucro)      até 55 pts
//  • variações da mesma página com o mesmo texto/criativo          até 20 pts
//  • alcance na UE (eu_total_reach), quando existir               até 15 pts
//  • bônus por rodar em vários países da lista                    até 10 pts
import crypto from 'node:crypto';
import { daysSince, formatPtNumber, normalize } from './util.js';

export const WEIGHTS = { days: 45, veteranBonus: 10, variations: 20, reach: 15, countries: 10 };

export function fingerprint({ bodies = [], titles = [], image_url = null }) {
  const text = normalize([bodies[0] || '', titles[0] || ''].join(' ')).slice(0, 400);
  const base = text.length >= 15 ? text : `${text}|${image_url || ''}`;
  return crypto.createHash('sha1').update(base).digest('hex').slice(0, 16);
}

/**
 * Agrupa anúncios ativos em "criativos" (mesma página + mesmo texto) e pontua cada grupo.
 * @param {object[]} ads anúncios ativos já convertidos (arrays em vez de JSON)
 * @param {number} totalCountries quantos países estão sendo monitorados
 */
export function rankAds(ads, { totalCountries = 6, now = new Date() } = {}) {
  const groups = new Map();
  for (const ad of ads) {
    const k = `${ad.page_id || ad.page_name}|${ad.fingerprint}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(ad);
  }

  const ranked = [];
  for (const members of groups.values()) {
    // Representante: o mais antigo no ar (é o que comprova o desempenho); desempate por alcance.
    members.sort((a, b) => (new Date(a.start_time || a.first_seen_at) - new Date(b.start_time || b.first_seen_at)) || ((b.eu_total_reach || 0) - (a.eu_total_reach || 0)));
    const rep = members[0];
    const days = daysSince(rep.start_time || rep.first_seen_at, now);
    const variations = Math.max(members.length, ...members.map((m) => m.collation_count || 0));
    const reachVals = members.map((m) => m.eu_total_reach).filter((v) => v != null);
    const reach = reachVals.length ? reachVals.reduce((a, b) => a + b, 0) : null;
    const countries = [...new Set(members.flatMap((m) => m.countries || []))];

    const sDays = (Math.min(days, 120) / 120) * WEIGHTS.days + (days >= 30 ? WEIGHTS.veteranBonus : 0);
    const sVar = (Math.min(variations - 1, 9) / 9) * WEIGHTS.variations;
    const sReach = reach ? Math.min(Math.log10(reach + 1) / 6, 1) * WEIGHTS.reach : 0;
    const sCountries = totalCountries > 1 ? (Math.min(countries.length - 1, totalCountries - 1) / (totalCountries - 1)) * WEIGHTS.countries : 0;
    const score = Math.round((sDays + sVar + sReach + Math.max(0, sCountries)) * 10) / 10;

    const parts = [`no ar há ${days} dia${days === 1 ? '' : 's'}`];
    if (variations > 1) parts.push(`${variations} variações`);
    if (reach) parts.push(`alcance ${formatPtNumber(reach)}`);
    if (countries.length > 1) parts.push(`${countries.length} países`);

    ranked.push({
      ad: rep,
      score,
      days,
      variations,
      reach,
      countries,
      variation_ids: members.map((m) => m.id),
      breakdown: {
        dias: Math.round(sDays * 10) / 10,
        variacoes: Math.round(sVar * 10) / 10,
        alcance: Math.round(sReach * 10) / 10,
        paises: Math.round(Math.max(0, sCountries) * 10) / 10,
      },
      why: parts.join(' · '),
    });
  }
  ranked.sort((a, b) => b.score - a.score || b.days - a.days);
  return ranked;
}
