// Plano B (opcional): coleta da Biblioteca de Anúncios via um "actor" do Apify,
// útil para Suíça e Reino Unido, onde a API oficial só devolve anúncios políticos.
// Respeite os termos de uso da Meta e do Apify. Ligue/desligue em Configurações.
import { getSecret, getSetting } from './config.js';
import { fetchRetry, log, safeJson } from './util.js';

function libraryUrl(country, term) {
  const p = new URLSearchParams({
    active_status: 'active', ad_type: 'all', country, q: term,
    search_type: 'keyword_unordered', media_type: 'all',
  });
  return `https://www.facebook.com/ads/library/?${p}`;
}

const first = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');

function toIso(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Converte um item do Apify para o mesmo formato usado pela API oficial (+ mídia). */
export function normalizeApifyItem(item, country) {
  const s = item.snapshot || item.snapshot_data || {};
  const cards = Array.isArray(s.cards) ? s.cards : [];
  const videos = Array.isArray(s.videos) ? s.videos : [];
  const images = Array.isArray(s.images) ? s.images : [];
  const body = first(s.body?.text, typeof s.body === 'string' ? s.body : null, item.ad_creative_body, item.adText, cards[0]?.body);
  const display = String(first(s.display_format, item.display_format, '') || '').toUpperCase();
  let format = null;
  if (display.includes('CAROUSEL') || cards.length > 1) format = 'CARROSSEL';
  else if (display.includes('VIDEO') || videos.length) format = 'VIDEO';
  else if (display.includes('IMAGE') || images.length) format = 'FOTO';

  const platforms = item.publisher_platform || item.publisher_platforms || item.platforms || [];
  const igUser = first(s.instagram_actor_name, item.instagram_actor_name, s.page_profile_uri?.includes('instagram.com') ? s.page_profile_uri.split('instagram.com/')[1]?.replace(/\/.*/, '') : null);

  return {
    id: String(first(item.ad_archive_id, item.adArchiveID, item.ad_id, item.id)),
    page_id: String(first(item.page_id, s.page_id, item.pageID, '') || ''),
    page_name: first(item.page_name, s.page_name, item.pageName, ''),
    ad_creative_bodies: body ? [body] : [],
    ad_creative_link_titles: [first(s.title, cards[0]?.title)].filter(Boolean),
    ad_creative_link_descriptions: [first(s.link_description, cards[0]?.link_description)].filter(Boolean),
    ad_creative_link_captions: [first(s.caption, cards[0]?.caption)].filter(Boolean),
    ad_delivery_start_time: toIso(first(item.start_date, item.startDate, item.ad_delivery_start_time)),
    ad_creation_time: toIso(first(item.start_date, item.startDate)),
    publisher_platforms: (Array.isArray(platforms) ? platforms : [platforms]).map((p) => String(p).toLowerCase()),
    languages: [],
    eu_total_reach: item.eu_total_reach ?? item.reach_estimate ?? null,
    target_ages: null,
    target_locations: null,
    beneficiary_payers: item.beneficiary_payers || null,
    _source: 'apify',
    _country: country,
    _collation_count: item.collation_count ?? item.collationCount ?? null,
    _media: {
      format,
      video_url: first(videos[0]?.video_hd_url, videos[0]?.video_sd_url, cards.find((c) => c.video_hd_url)?.video_hd_url, cards.find((c) => c.video_sd_url)?.video_sd_url),
      image_url: first(images[0]?.original_image_url, images[0]?.resized_image_url, videos[0]?.video_preview_image_url, cards[0]?.original_image_url, cards[0]?.resized_image_url, cards[0]?.video_preview_image_url),
      cta_text: first(s.cta_text, cards[0]?.cta_text),
      link_url: first(s.link_url, cards[0]?.link_url),
      instagram_handle: igUser || null,
    },
  };
}

/**
 * Roda o actor uma vez com todas as combinações país × palavra-chave.
 * Usa run-sync-get-dataset-items (resposta direta, limite de ~5 min por execução).
 */
export async function collectViaApify({ countries, keywords, onLog }) {
  const token = getSecret('apify_token');
  if (!token) throw new Error('Token do Apify não configurado.');
  const actor = getSetting('apify_actor');
  const maxItems = Number(getSetting('apify_max_items')) || 200;
  const urls = [];
  for (const c of countries) for (const k of keywords) urls.push({ url: libraryUrl(c, k), _country: c });

  const extra = safeJson(getSetting('apify_input_extra'), {}) || {};
  const input = {
    urls: urls.map(({ url }) => ({ url })),
    count: maxItems,
    limitPerSource: Math.max(10, Math.ceil(maxItems / urls.length)),
    'scrapePageAds.activeStatus': 'active',
    ...extra,
  };
  onLog?.(`Apify: rodando ${actor} com ${urls.length} buscas (${countries.join(', ')})…`);
  const res = await fetchRetry(
    `https://api.apify.com/v2/acts/${encodeURIComponent(actor)}/run-sync-get-dataset-items?timeout=290&format=json`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(input) },
    { retries: 1, timeoutMs: 320000 },
  );
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Apify respondeu ${res.status}: ${t.slice(0, 300)}`);
  }
  const items = await res.json();
  if (!Array.isArray(items)) return [];

  // Descobre o país pelo URL de origem, quando o actor devolve esse campo.
  const out = [];
  for (const it of items) {
    const srcUrl = it.url || it.inputUrl || it.source_url || '';
    const m = /[?&]country=([A-Z]{2})/.exec(srcUrl);
    const country = m ? m[1] : countries.length === 1 ? countries[0] : null;
    try {
      const n = normalizeApifyItem(it, country);
      if (n.id && n.id !== 'undefined') out.push(n);
    } catch (e) {
      log.warn('Item do Apify ignorado:', e.message);
    }
  }
  onLog?.(`Apify: ${out.length} anúncios recebidos.`);
  return out;
}
