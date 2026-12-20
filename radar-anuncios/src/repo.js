// Acesso a dados dos anúncios: conversão de linhas, gravação e consultas usadas pelo painel.
import { db } from './db.js';
import { NICHES, getSetting } from './config.js';
import { rankAds, fingerprint } from './scoring.js';
import { normalize, safeJson, spNow, daysSince } from './util.js';
import { publicAdLibraryUrl } from './meta.js';

const J = (v) => (v == null ? null : JSON.stringify(v));

export function rowToAd(r) {
  if (!r) return null;
  return {
    ...r,
    bodies: safeJson(r.bodies, []),
    titles: safeJson(r.titles, []),
    descriptions: safeJson(r.descriptions, []),
    captions: safeJson(r.captions, []),
    platforms: safeJson(r.platforms, []),
    languages: safeJson(r.languages, []),
    target_ages: safeJson(r.target_ages, null),
    target_locations: safeJson(r.target_locations, null),
    beneficiary_payers: safeJson(r.beneficiary_payers, null),
    countries: safeJson(r.countries, []),
    niches: safeJson(r.niches, []),
    keywords: safeJson(r.keywords, []),
    active: Boolean(r.active),
  };
}

export function detectNiches(text, keywords = []) {
  const t = normalize(`${text} ${keywords.join(' ')}`);
  return Object.entries(NICHES)
    .filter(([, n]) => n.terms.some((term) => t.includes(normalize(term))))
    .map(([k]) => k);
}

const PT_MARKERS = [' voce ', ' nao ', ' para ', ' amor ', ' sua ', ' seu ', ' com ', ' que ', ' consulta ', ' agora ', ' vida ', ' whatsapp ', ' esta ', ' ja '];
const PT_ACCENTS = /[ãõç]/i;
export function looksPortuguese(text) {
  if (!text) return false;
  const t = ` ${normalize(text)} `;
  const hits = PT_MARKERS.filter((m) => t.includes(m)).length;
  return hits >= 3 || (hits >= 2 && PT_ACCENTS.test(text));
}

/** Insere ou atualiza um anúncio vindo da Meta ou do Apify. */
export function upsertAd(raw, { country, keyword, nowIso, today }) {
  const existing = db.prepare('SELECT * FROM ads WHERE id = ?').get(raw.id);
  const bodies = raw.ad_creative_bodies || [];
  const titles = raw.ad_creative_link_titles || [];
  const text = [...bodies, ...titles, ...(raw.ad_creative_link_descriptions || [])].join(' ');
  const prev = existing ? rowToAd(existing) : null;
  const countries = [...new Set([...(prev?.countries || []), country].filter(Boolean))];
  const keywords = [...new Set([...(prev?.keywords || []), keyword].filter(Boolean))];
  const niches = detectNiches(text, keywords);
  const media = raw._media || {};
  const fp = fingerprint({ bodies, titles, image_url: media.image_url || prev?.image_url });

  if (!existing) {
    db.prepare(`INSERT INTO ads (id, source, page_id, page_name, bodies, titles, descriptions, captions, snapshot_url,
      platforms, languages, eu_total_reach, target_ages, target_locations, beneficiary_payers, creation_time, start_time,
      countries, niches, keywords, fingerprint, collation_count, format, video_url, image_url, cta_text, link_url,
      instagram_handle, media_checked_at, first_seen_at, last_seen_at, first_seen_date, active)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`).run(
      raw.id, raw._source || 'meta', raw.page_id || null, raw.page_name || null, J(bodies), J(titles),
      J(raw.ad_creative_link_descriptions || []), J(raw.ad_creative_link_captions || []), publicAdLibraryUrl(raw.id),
      J(raw.publisher_platforms || []), J(raw.languages || []), raw.eu_total_reach ?? null, J(raw.target_ages ?? null),
      J(raw.target_locations ?? null), J(raw.beneficiary_payers ?? null), raw.ad_creation_time || null,
      raw.ad_delivery_start_time || null, J(countries), J(niches), J(keywords), fp, raw._collation_count ?? null,
      media.format || null, media.video_url || null, media.image_url || null, media.cta_text || null, media.link_url || null,
      media.instagram_handle || null, raw._media ? nowIso : null, nowIso, nowIso, today,
    );
    return 'novo';
  }

  db.prepare(`UPDATE ads SET page_name = COALESCE(?, page_name), bodies = ?, titles = ?, descriptions = ?, captions = ?,
      platforms = ?, languages = ?, eu_total_reach = COALESCE(?, eu_total_reach), target_ages = COALESCE(?, target_ages),
      target_locations = COALESCE(?, target_locations), beneficiary_payers = COALESCE(?, beneficiary_payers),
      start_time = COALESCE(?, start_time), countries = ?, niches = ?, keywords = ?, fingerprint = ?,
      collation_count = COALESCE(?, collation_count),
      format = COALESCE(format, ?), video_url = COALESCE(?, video_url), image_url = COALESCE(?, image_url),
      cta_text = COALESCE(cta_text, ?), link_url = COALESCE(link_url, ?), instagram_handle = COALESCE(instagram_handle, ?),
      last_seen_at = ?, active = 1, ended_at = NULL WHERE id = ?`).run(
    raw.page_name || null, J(bodies.length ? bodies : prev.bodies), J(titles.length ? titles : prev.titles),
    J(raw.ad_creative_link_descriptions?.length ? raw.ad_creative_link_descriptions : prev.descriptions),
    J(raw.ad_creative_link_captions?.length ? raw.ad_creative_link_captions : prev.captions),
    J(raw.publisher_platforms?.length ? raw.publisher_platforms : prev.platforms),
    J(raw.languages?.length ? raw.languages : prev.languages), raw.eu_total_reach ?? null,
    J(raw.target_ages ?? null) , J(raw.target_locations ?? null), J(raw.beneficiary_payers ?? null),
    raw.ad_delivery_start_time || null, J(countries), J(niches), J(keywords), fp, raw._collation_count ?? null,
    media.format || null, media.video_url || null, media.image_url || null, media.cta_text || null, media.link_url || null,
    media.instagram_handle || null, nowIso, raw.id,
  );
  return 'atualizado';
}

// ---------- páginas ignoradas ----------
export function ignoredList() {
  return db.prepare('SELECT * FROM ignored_pages ORDER BY value').all();
}
export function isIgnored(ad, list = ignoredList()) {
  const name = normalize(ad.page_name || '');
  return list.some((i) => i.value === String(ad.page_id) || (name && normalize(i.value) === name));
}

// ---------- consultas ----------
export function activeAds({ country, format, niche } = {}) {
  const ignored = ignoredList();
  return db.prepare('SELECT * FROM ads WHERE active = 1').all().map(rowToAd).filter((a) => {
    if (isIgnored(a, ignored)) return false;
    if (country && !a.countries.includes(country)) return false;
    if (niche && !a.niches.includes(niche)) return false;
    if (format) {
      if (format === 'VIDEO' && !['VIDEO', 'VSL'].includes(a.format)) return false;
      if (format !== 'VIDEO' && a.format !== format) return false;
    }
    return true;
  });
}

export function currentRanking(filters = {}, limit = 10) {
  const countries = getSetting('countries') || [];
  return rankAds(activeAds(filters), { totalCountries: countries.length || 6 }).slice(0, limit);
}

export function getAnalysis(adId) {
  const r = db.prepare('SELECT data, model, created_at FROM analyses WHERE ad_id = ?').get(adId);
  return r ? { ...safeJson(r.data, {}), model: r.model, created_at: r.created_at } : null;
}
export function getTranscript(adId) {
  return db.prepare('SELECT text, error, created_at FROM transcripts WHERE ad_id = ?').get(adId) || null;
}

/** Monta o objeto que o navegador recebe (nunca inclui tokens). */
export function presentAd(ad, extra = {}) {
  if (!ad) return null;
  const fav = db.prepare('SELECT note FROM favorites WHERE ad_id = ?').get(ad.id);
  const igGuess = ad.instagram_handle
    ? { handle: ad.instagram_handle.replace(/^@/, ''), url: `https://www.instagram.com/${ad.instagram_handle.replace(/^@/, '')}/`, confirmed: true }
    : ad.page_name
      ? { handle: null, url: `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(ad.page_name)}`, confirmed: false }
      : null;
  return {
    id: ad.id,
    source: ad.source,
    page_id: ad.page_id,
    page_name: ad.page_name,
    page_url: ad.page_id ? `https://www.facebook.com/${ad.page_id}` : null,
    instagram: igGuess,
    payers: ad.beneficiary_payers,
    body: ad.bodies?.[0] || '',
    bodies: ad.bodies,
    title: ad.titles?.[0] || '',
    description: ad.descriptions?.[0] || '',
    caption: ad.captions?.[0] || '',
    cta: ad.cta_text,
    link_url: ad.link_url,
    countries: ad.countries,
    platforms: ad.platforms,
    target_ages: ad.target_ages,
    eu_total_reach: ad.eu_total_reach,
    start_time: ad.start_time,
    days: daysSince(ad.start_time || ad.first_seen_at),
    first_seen_date: ad.first_seen_date,
    format: ad.format,
    video_url: ad.video_url,
    image_url: ad.image_url,
    video_duration: ad.video_duration,
    niches: ad.niches,
    active: ad.active,
    ended_at: ad.ended_at,
    library_url: publicAdLibraryUrl(ad.id),
    favorite: fav ? { note: fav.note } : null,
    analysis: getAnalysis(ad.id),
    transcript: getTranscript(ad.id),
    ...extra,
  };
}

export function presentRanked(item, rank) {
  return presentAd(item.ad, {
    rank,
    score: item.score,
    why: item.why,
    variations: item.variations,
    reach_total: item.reach,
    countries: item.countries,
    breakdown: item.breakdown,
  });
}

export function today() {
  return spNow().date;
}
