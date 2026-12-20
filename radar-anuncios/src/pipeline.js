// Execução diária: coleta → deduplicação → mídia → ranking → histórico → IA → transcrição → alertas.
import { db, tx, cachePurge } from './db.js';
import { getSetting, getSecret, getState, setState } from './config.js';
import { searchAds, MetaError } from './meta.js';
import { collectViaApify } from './apify.js';
import { parseSnapshot, videoDuration, finalFormat } from './media.js';
import { rankAds } from './scoring.js';
import { upsertAd, activeAds, rowToAd, looksPortuguese, ignoredList, isIgnored, presentRanked } from './repo.js';
import { analyzeMany } from './ai.js';
import { transcribeMany } from './transcribe.js';
import { log, sleep, spNow } from './util.js';

let running = null;
export const isRunning = () => Boolean(running);

function isPortuguese(raw) {
  const langs = (raw.languages || []).map((l) => String(l).toLowerCase());
  if (langs.length) return langs.includes('pt') || langs.some((l) => l.startsWith('pt'));
  if (!getSetting('portuguese_heuristic')) return raw._source === 'apify' ? false : true;
  const text = [...(raw.ad_creative_bodies || []), ...(raw.ad_creative_link_titles || [])].join(' ');
  return looksPortuguese(text);
}

/** Busca imagem/vídeo/CTA dos anúncios ainda não verificados (com cache permanente por anúncio). */
async function enrichMedia(priorityIds, onLog, limit = 250) {
  const pending = db.prepare("SELECT * FROM ads WHERE active = 1 AND media_checked_at IS NULL").all().map(rowToAd);
  const order = new Map(priorityIds.map((id, i) => [id, i]));
  pending.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  const batch = pending.slice(0, limit);
  let ok = 0;
  for (const ad of batch) {
    const m = ad.source === 'meta' ? await parseSnapshot(ad.id) : null;
    if (m) ok++;
    db.prepare(`UPDATE ads SET format = COALESCE(?, format), video_url = COALESCE(?, video_url), image_url = COALESCE(?, image_url),
      cta_text = COALESCE(?, cta_text), link_url = COALESCE(?, link_url), instagram_handle = COALESCE(?, instagram_handle),
      media_checked_at = ? WHERE id = ?`).run(
      m?.format || null, m?.video_url || null, m?.image_url || null, m?.cta_text || null, m?.link_url || null,
      m?.instagram_handle || null, new Date().toISOString(), ad.id,
    );
    if (ad.source === 'meta') await sleep(700);
  }
  // Duração dos vídeos (para separar VÍDEO de VSL).
  const vids = db.prepare("SELECT id, video_url, format FROM ads WHERE active = 1 AND video_url IS NOT NULL AND video_duration IS NULL AND format IN ('VIDEO')").all();
  vids.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  for (const v of vids.slice(0, 80)) {
    const d = await videoDuration(v.video_url);
    db.prepare('UPDATE ads SET video_duration = ?, format = ? WHERE id = ?').run(d ?? -1, finalFormat(v.format, d), v.id);
  }
  onLog(`Mídia: ${batch.length} anúncio(s) verificados (${ok} com prévia), ${Math.min(vids.length, 80)} vídeo(s) medidos.`);
}

function saveTopDaily(date, ranked) {
  tx(() => {
    db.prepare('DELETE FROM top_daily WHERE date = ?').run(date);
    ranked.slice(0, 10).forEach((item, i) => {
      const p = presentRanked(item, i + 1);
      db.prepare('INSERT INTO top_daily (date, rank, ad_id, score, reasons, page_name, snapshot) VALUES (?,?,?,?,?,?,?)').run(
        date, i + 1, item.ad.id, item.score,
        JSON.stringify({ why: item.why, breakdown: item.breakdown, variations: item.variations, days: item.days }),
        item.ad.page_name,
        JSON.stringify({ body: p.body, title: p.title, format: p.format, image_url: p.image_url, countries: p.countries, start_time: p.start_time }),
      );
    });
  });
}

function computeAlerts(date) {
  const threshold = Number(getSetting('alert_threshold')) || 3;
  const ignored = ignoredList();
  const rows = db.prepare(`SELECT page_id, page_name, COUNT(*) AS n, GROUP_CONCAT(id) AS ids FROM ads
    WHERE first_seen_date = ? AND active = 1 GROUP BY COALESCE(page_id, page_name) HAVING n >= ?`).all(date, threshold);
  let created = 0;
  for (const r of rows) {
    if (isIgnored(r, ignored)) continue;
    const res = db.prepare(`INSERT INTO alerts (date, page_id, page_name, count, ad_ids, created_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(date, page_id) DO UPDATE SET count = excluded.count, ad_ids = excluded.ad_ids`)
      .run(date, r.page_id, r.page_name, r.n, r.ids, new Date().toISOString());
    if (res.changes) created++;
  }
  return created;
}

/**
 * Roda a coleta completa. kind: agendada | nova-tentativa | manual | externa | recuperação
 */
export function runCollection(kind = 'manual') {
  if (running) return running;
  running = (async () => {
    const started = new Date();
    const startedIso = started.toISOString();
    const today = spNow().date;
    const lines = [];
    const stats = { requests: 0 };
    const onLog = (m) => { lines.push(`${new Date().toISOString().slice(11, 19)} ${m}`); log.info(m); };
    const runId = Number(db.prepare("INSERT INTO runs (kind, run_date, started_at, status) VALUES (?, ?, ?, 'rodando')")
      .run(kind, today, startedIso).lastInsertRowid);

    const keywords = getSetting('keywords') || [];
    const countries = getSetting('countries') || [];
    const apifyOn = getSetting('apify_enabled') && getSecret('apify_token');
    const apifyCountries = apifyOn ? (getSetting('apify_countries') || []).filter((c) => countries.includes(c)) : [];
    const metaCountries = countries.filter((c) => !apifyCountries.includes(c));
    const maxPages = Number(getSetting('max_pages_per_query')) || 5;

    let found = 0; let kept = 0; let okQueries = 0;
    const failedKeywords = new Set();
    const errors = [];
    const ignored = ignoredList();

    try {
      // 1) API oficial da Meta
      if (metaCountries.length && keywords.length) {
        if (!getSecret('meta_token')) throw new MetaError('Token da Meta não configurado. Vá em Configurações e cole o token.', { fatal: true });
        onLog(`Meta: ${keywords.length} palavra(s)-chave × ${metaCountries.length} país(es) (${metaCountries.join(', ')}).`);
        for (const country of metaCountries) {
          for (const term of keywords) {
            try {
              const ads = await searchAds({ term, country, stats, maxPages });
              okQueries++;
              found += ads.length;
              let localKept = 0;
              tx(() => {
                for (const raw of ads) {
                  if (!raw.id || !isPortuguese(raw)) continue;
                  if (isIgnored(raw, ignored)) continue;
                  upsertAd(raw, { country, keyword: term, nowIso: new Date().toISOString(), today });
                  localKept++;
                }
              });
              kept += localKept;
              if (ads.length) onLog(`  ${country} · "${term}": ${ads.length} ativo(s), ${localKept} em português.`);
            } catch (e) {
              if (e.fatal) throw e;
              failedKeywords.add(term);
              errors.push(`${country}/"${term}": ${e.message}`);
              onLog(`  ${country} · "${term}": erro — ${e.message}`);
              if (okQueries === 0 && errors.length >= 3) throw new Error(`As primeiras buscas falharam (${e.message}). Verifique a conexão e o token.`);
            }
          }
        }
      }

      // 2) Plano B (Apify) para Suíça / Reino Unido
      if (apifyCountries.length) {
        try {
          const items = await collectViaApify({ countries: apifyCountries, keywords, onLog });
          okQueries++;
          tx(() => {
            for (const raw of items) {
              if (!isPortuguese(raw) || isIgnored(raw, ignored)) continue;
              upsertAd(raw, { country: raw._country, keyword: null, nowIso: new Date().toISOString(), today });
              kept++;
            }
          });
          found += items.length;
        } catch (e) {
          errors.push(`Apify: ${e.message}`);
          onLog(`Apify: erro — ${e.message}`);
          apifyCountries.forEach((c) => failedKeywords.add(`apify:${c}`));
        }
      }

      if (okQueries === 0) throw new Error(errors[0] || 'Nenhuma busca foi concluída.');

      // 3) Quem saiu do ar: não apareceu nesta coleta (cuidado com buscas que falharam).
      const unseen = db.prepare('SELECT * FROM ads WHERE active = 1 AND last_seen_at < ?').all(startedIso).map(rowToAd);
      let ended = 0;
      tx(() => {
        for (const ad of unseen) {
          const viaApify = ad.source === 'apify';
          const risky = viaApify ? ad.countries.some((c) => failedKeywords.has(`apify:${c}`)) : ad.keywords.some((k) => failedKeywords.has(k));
          if (risky) continue;
          db.prepare('UPDATE ads SET active = 0, ended_at = ? WHERE id = ?').run(new Date().toISOString(), ad.id);
          ended++;
        }
      });
      onLog(`Coleta: ${found} resultado(s), ${kept} em português; ${ended} anúncio(s) saíram do ar.`);

      // 4) Ranking preliminar → prioriza mídia dos melhores → ranking final
      const totalCountries = countries.length || 6;
      let ranked = rankAds(activeAds(), { totalCountries });
      // Links de imagem/vídeo do CDN da Meta expiram: renova a mídia dos 30 primeiros a cada 2 dias.
      const stale = new Date(Date.now() - 2 * 86400000).toISOString();
      for (const r of ranked.slice(0, 30)) {
        db.prepare("UPDATE ads SET media_checked_at = NULL WHERE id = ? AND source = 'meta' AND media_checked_at < ?").run(r.ad.id, stale);
      }
      await enrichMedia(ranked.slice(0, 120).flatMap((r) => r.variation_ids), onLog);
      ranked = rankAds(activeAds(), { totalCountries });
      saveTopDaily(today, ranked);
      onLog(`Top 10 salvo no histórico (${ranked.length} criativo(s) únicos ativos).`);

      // 5) Alertas (não roda no primeiro dia, quando tudo é "novo")
      if (!getState('baseline_date')) setState('baseline_date', today);
      if (getState('baseline_date') !== today) {
        const n = computeAlerts(today);
        if (n) onLog(`Alertas: ${n} página(s) lançaram ${getSetting('alert_threshold')}+ anúncios hoje.`);
      }

      // 6) Transcrição e IA do Top 10
      const top10 = ranked.slice(0, 10).map((r) => rowToAd(db.prepare('SELECT * FROM ads WHERE id = ?').get(r.ad.id)));
      await transcribeMany(top10, onLog);
      await analyzeMany(top10, onLog);
      cachePurge();

      const status = errors.length ? 'parcial' : 'ok';
      db.prepare('UPDATE runs SET finished_at = ?, status = ?, ads_found = ?, requests = ?, error = ?, log = ? WHERE id = ?')
        .run(new Date().toISOString(), status, kept, stats.requests, errors.length ? errors.slice(0, 5).join(' | ') : null, JSON.stringify(lines), runId);
      return { status, kept, errors };
    } catch (e) {
      onLog(`FALHOU: ${e.message}`);
      db.prepare("UPDATE runs SET finished_at = ?, status = 'erro', ads_found = ?, requests = ?, error = ?, log = ? WHERE id = ?")
        .run(new Date().toISOString(), kept, stats.requests, e.message, JSON.stringify(lines), runId);
      return { status: 'erro', error: e.message };
    }
  })().finally(() => { running = null; });
  return running;
}

/** Teve coleta bem-sucedida hoje (horário de Brasília)? */
export function succeededToday() {
  return Boolean(db.prepare("SELECT 1 FROM runs WHERE run_date = ? AND status IN ('ok','parcial') LIMIT 1").get(spNow().date));
}
