// Painel do Radar de Anúncios (sem frameworks). Todo texto de terceiros passa por esc().
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const conteudo = $('#conteudo');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https:\/\//i.test(String(u || '')) ? esc(u) : '#');

const PLATAFORMAS = { facebook: 'Facebook', instagram: 'Instagram', messenger: 'Messenger', audience_network: 'Audience Network', threads: 'Threads', whatsapp: 'WhatsApp' };
const FORMATOS = { VIDEO: 'VÍDEO', VSL: 'VSL', FOTO: 'FOTO', CARROSSEL: 'CARROSSEL' };
let PAISES = {};
let NICHOS = {};
let abaAtual = 'top';
const cacheAnuncios = new Map();

// ---------- utilidades ----------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, ms);
}

const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const horaBR = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '');
const diaRel = (iso) => {
  if (!iso) return '';
  const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const ontem = new Date(Date.now() - 86400000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const d = dataBR(iso);
  return d === hoje ? 'hoje' : d === ontem ? 'ontem' : d;
};
const numBR = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mi` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n));

function filtrosQS() {
  const p = new URLSearchParams();
  if ($('#f-pais').value) p.set('country', $('#f-pais').value);
  if ($('#f-formato').value) p.set('format', $('#f-formato').value);
  if ($('#f-nicho').value) p.set('niche', $('#f-nicho').value);
  const s = p.toString();
  return s ? `?${s}` : '';
}

function idades(t) {
  if (!t) return '—';
  if (Array.isArray(t)) return t.length >= 2 ? `${t[0]}–${t[t.length - 1]}` : t.join(', ');
  if (typeof t === 'object') return `${t.min ?? t.age_min ?? '?'}–${t.max ?? t.age_max ?? '?'}`;
  return String(t);
}

function pagadores(p) {
  if (!p || (Array.isArray(p) && !p.length)) return '—';
  const arr = Array.isArray(p) ? p : [p];
  return arr.map((x) => (typeof x === 'string' ? x : [x.payer && `Pago por ${x.payer}`, x.beneficiary && `Beneficiário: ${x.beneficiary}`].filter(Boolean).join(' · '))).map(esc).join('<br>');
}

// ---------- cartão de anúncio ----------
function midia(a) {
  const selo = a.format ? `<span class="selo ${esc(a.format)}">${esc(FORMATOS[a.format] || a.format)}${a.format === 'VSL' && a.video_duration > 0 ? ` · ${Math.round(a.video_duration)}s` : ''}</span>` : '';
  if (a.video_url) {
    return `<div class="midia">${selo}<video controls preload="none" playsinline referrerpolicy="no-referrer" ${a.image_url ? `poster="${safeUrl(a.image_url)}"` : ''} src="${safeUrl(a.video_url)}"></video></div>`;
  }
  if (a.image_url) {
    return `<div class="midia">${selo}<img loading="lazy" referrerpolicy="no-referrer" alt="Prévia do criativo" src="${safeUrl(a.image_url)}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'vazio',textContent:'Prévia expirou — abra na Biblioteca de Anúncios'}))"></div>`;
  }
  return `<div class="midia">${selo}<div class="vazio">Sem prévia disponível<br>Abra na Biblioteca de Anúncios</div></div>`;
}

function analiseHTML(a) {
  let html = '';
  if (a.analysis) {
    const x = a.analysis;
    html += `<div class="ia"><p><span class="rot">🎣 Gancho (3s):</span> ${esc(x.gancho)}</p>
      <p><span class="rot">💡 Promessa:</span> ${esc(x.promessa)}</p>
      <p><span class="rot">👉 CTA:</span> ${esc(x.cta)}</p>
      <p><span class="rot">✍️ Minha versão:</span> ${esc(x.ideia)}</p></div>`;
  }
  if (a.transcript?.text) {
    html += `<details class="ia transc"><summary>🎙️ Transcrição dos primeiros 30s</summary><p>${esc(a.transcript.text)}</p></details>`;
  }
  return html;
}

function cartao(a, { mostrarRank = true } = {}) {
  cacheAnuncios.set(a.id, a);
  const rank = mostrarRank && a.rank ? `<div class="posicao p${a.rank}">${a.rank}</div>` : '';
  const mov = a.movement === 'subiu' ? `<span class="mov subiu">▲ era #${a.prev_rank}</span>`
    : a.movement === 'caiu' ? `<span class="mov caiu">▼ era #${a.prev_rank}</span>`
      : a.movement === 'novo' ? '<span class="mov novo">● novo no Top</span>' : '';
  const pontos = a.score != null ? `<div class="pontos"><b>${a.score}</b><span>pontos</span><br>${mov}</div>` : `<div class="pontos"><span>no ar há</span><b>${a.days}</b><span>dias</span></div>`;
  const ig = a.instagram ? (a.instagram.confirmed
    ? `<a href="${safeUrl(a.instagram.url)}" target="_blank" rel="noopener noreferrer">📸 @${esc(a.instagram.handle)}</a>`
    : `<a href="${safeUrl(a.instagram.url)}" target="_blank" rel="noopener noreferrer" title="Busca pelo nome da página">📸 achar no Instagram</a>`) : '';
  const texto = a.body || a.description || '';
  return `<article class="cartao" data-id="${esc(a.id)}">
    <div class="cartao-topo">
      ${rank}
      <div class="pagina-nome"><strong title="${esc(a.page_name)}">${esc(a.page_name || 'Página sem nome')}</strong>
        <div class="links">${a.page_url ? `<a href="${safeUrl(a.page_url)}" target="_blank" rel="noopener noreferrer">📘 Facebook</a>` : ''}${ig}</div>
      </div>
      ${pontos}
    </div>
    ${a.why ? `<div class="porque">${esc(a.why)}</div>` : ''}
    ${midia(a)}
    <div class="corpo">
      ${a.title ? `<div class="titulo-anuncio">${esc(a.title)}</div>` : ''}
      ${texto ? `<div class="texto">${esc(texto)}</div><button class="mais" type="button" data-acao="mais">ver texto completo</button>` : '<div class="sutil">(anúncio sem texto)</div>'}
      ${a.bodies && a.bodies.length > 1 ? `<div class="sutil">+${a.bodies.length - 1} versão(ões) de texto neste anúncio</div>` : ''}
      <dl class="meta">
        ${a.cta ? `<dt>Chamada</dt><dd><span class="cta">${esc(a.cta)}</span></dd>` : ''}
        ${a.description && a.description !== texto ? `<dt>Descrição</dt><dd>${esc(a.description)}</dd>` : ''}
        <dt>Quem paga</dt><dd>${pagadores(a.payers)}</dd>
        <dt>Países</dt><dd>${(a.countries || []).map((c) => `<span class="chip">${esc(PAISES[c] || c)}</span>`).join('') || '—'}</dd>
        <dt>Plataformas</dt><dd>${(a.platforms || []).map((p) => `<span class="chip">${esc(PLATAFORMAS[p] || p)}</span>`).join('') || '—'}</dd>
        <dt>Idade</dt><dd>${esc(idades(a.target_ages))}</dd>
        <dt>Início</dt><dd>${dataBR(a.start_time)} · <b>no ar há ${a.days} dia${a.days === 1 ? '' : 's'}</b>${a.active === false ? ' · <span class="tag-bad">saiu do ar</span>' : ''}</dd>
        ${a.eu_total_reach ? `<dt>Alcance UE</dt><dd>${numBR(a.eu_total_reach)}</dd>` : ''}
      </dl>
      ${analiseHTML(a)}
      ${a.favorite?.note ? `<div class="ia"><span class="rot">📝 Minha nota:</span> ${esc(a.favorite.note)}</div>` : ''}
    </div>
    <div class="acoes">
      <a href="${safeUrl(a.library_url)}" target="_blank" rel="noopener noreferrer" class="primario">Ver na Biblioteca de Anúncios</a>
      <button type="button" data-acao="copiar">📋 Copiar texto</button>
      <button type="button" data-acao="favoritar" class="${a.favorite ? 'fav-on' : ''}">${a.favorite ? '⭐ Favorito' : '☆ Salvar nos favoritos'}</button>
      <button type="button" data-acao="analisar">🤖 ${a.analysis ? 'Refazer análise' : 'Analisar com IA'}</button>
      ${a.video_url ? `<button type="button" data-acao="transcrever">🎙️ ${a.transcript?.text ? 'Transcrever de novo' : 'Transcrever 30s'}</button>` : ''}
    </div>
  </article>`;
}

function grade(items, vazio, opts) {
  if (!items.length) return `<div class="vazio-lista">${vazio}</div>`;
  return `<div class="grade">${items.map((a) => cartao(a, opts)).join('')}</div>`;
}

const semDados = () => `Ainda não há anúncios coletados.<br><span class="sutil">Cole o token da Meta em Configurações e clique em “Coletar agora”.</span><br><button class="botao primario" data-ir="config" type="button">Ir para Configurações</button>`;

// ---------- abas ----------
const ABAS = {
  async top() {
    const { items } = await api(`/api/top${filtrosQS()}`);
    return `<p class="sutil">Os 10 criativos com mais sinais de que estão dando resultado (dias no ar, variações, alcance e países). Use como inspiração — não para copiar.</p>${grade(items, semDados())}`;
  },
  async novos() {
    const { items, baseline_today } = await api(`/api/new${filtrosQS()}`);
    const nota = baseline_today ? '<p class="aviso">Hoje foi a primeira coleta: a partir de amanhã esta aba mostra só o que apareceu nas últimas 24h.</p>' : '';
    return `${nota}<p class="sutil">${items.length} anúncio(s) que apareceram nas últimas 24h.</p>${grade(items, 'Nenhum anúncio novo nas últimas 24h.', { mostrarRank: false })}`;
  },
  async veteranos() {
    const { items } = await api(`/api/veterans${filtrosQS()}`);
    return `<p class="sutil">${items.length} criativo(s) há mais de 30 dias no ar — forte sinal de que dão lucro.</p>${grade(items, 'Nenhum anúncio com mais de 30 dias no ar (ainda).')}`;
  },
  async paginas() {
    const { items } = await api(`/api/pages${filtrosQS()}`);
    if (!items.length) return `<div class="vazio-lista">${semDados()}</div>`;
    return `<p class="sutil">Páginas concorrentes com mais anúncios ativos.</p><div class="rolagem"><table class="tabela">
      <thead><tr><th>#</th><th>Página</th><th>Ativos</th><th>Novos hoje</th><th>Mais antigo</th><th>Formatos</th><th>Países</th><th></th></tr></thead>
      <tbody>${items.map((p, i) => `<tr>
        <td>${i + 1}</td>
        <td><b>${esc(p.page_name || '—')}</b><br><span class="sutil">${(p.niches || []).map((n) => esc(NICHOS[n] || n)).join(', ')}</span></td>
        <td><b>${p.ads}</b></td>
        <td>${p.new_today ? `<span class="tag-warn">+${p.new_today}</span>` : '0'}</td>
        <td>${p.oldest_days} dias</td>
        <td>${Object.entries(p.formats).map(([f, n]) => `<span class="chip">${esc(FORMATOS[f] || f)} ${n}</span>`).join('') || '—'}</td>
        <td>${p.countries.map((c) => esc(c)).join(', ')}</td>
        <td>${p.page_url ? `<a href="${safeUrl(p.page_url)}" target="_blank" rel="noopener noreferrer">Facebook</a><br>` : ''}${p.library_url ? `<a href="${safeUrl(p.library_url)}" target="_blank" rel="noopener noreferrer">Biblioteca</a>` : ''}
          <br><button class="mais" type="button" data-ignorar="${esc(p.page_id || p.page_name)}" data-nome="${esc(p.page_name)}">ignorar</button></td>
      </tr>`).join('')}</tbody></table></div>`;
  },
  async historico() {
    const { dates } = await api('/api/history?days=60');
    if (!dates.length) return '<div class="vazio-lista">O histórico começa a ser gravado na primeira coleta.</div>';
    return `<p class="sutil">Top 10 de cada dia. ▲ subiu · ▼ caiu · ● entrou · e quem saiu do ranking ou do ar.</p>${dates.map((d) => `
      <section class="dia"><h3>${d.date.split('-').reverse().join('/')}</h3><ol>
      ${d.entries.map((e) => `<li>
        <span class="r">${e.rank}</span>
        ${e.snapshot?.image_url ? `<img class="mini" loading="lazy" referrerpolicy="no-referrer" src="${safeUrl(e.snapshot.image_url)}" alt="" onerror="this.style.visibility='hidden'">` : '<span class="mini"></span>'}
        <span style="flex:1;min-width:0"><b>${esc(e.page_name || '—')}</b> <span class="sutil">${esc(e.score)} pts</span><br><span class="sutil">${esc(e.why || '')}</span></span>
        <span class="mov ${esc(e.movement || '')}">${e.movement === 'subiu' ? `▲ ${e.prev_rank}→${e.rank}` : e.movement === 'caiu' ? `▼ ${e.prev_rank}→${e.rank}` : e.movement === 'entrou' ? '● entrou' : ''}</span>
        ${e.active ? '' : '<span class="tag-bad" title="Saiu do ar">⏹</span>'}
        <a href="https://www.facebook.com/ads/library/?id=${encodeURIComponent(e.ad_id)}" target="_blank" rel="noopener noreferrer">ver</a>
      </li>`).join('')}</ol>
      ${d.left?.length ? `<div class="saiu">Saíram do Top 10: ${d.left.map((l) => `${esc(l.page_name || '—')} (era #${l.prev_rank}${l.active ? '' : ', saiu do ar'})`).join(' · ')}</div>` : ''}
      </section>`).join('')}`;
  },
  async favoritos() {
    const { items } = await api('/api/favorites');
    return `<p class="sutil">Seu arquivo de referências. Os favoritos continuam aqui mesmo depois que o anúncio sai do ar.</p>${grade(items, 'Nenhum favorito ainda. Use “☆ Salvar nos favoritos” nos cartões.', { mostrarRank: false })}`;
  },
  async alertas() {
    const { items } = await api('/api/alerts');
    api('/api/alerts/seen', { method: 'POST' }).then(atualizarStatus).catch(() => {});
    if (!items.length) return '<div class="vazio-lista">Nenhum alerta. Você será avisado quando um concorrente lançar 3+ anúncios novos no mesmo dia.</div>';
    return `<p class="sutil">Concorrentes que lançaram vários anúncios novos no mesmo dia — sinal de que acharam algo que funciona.</p>
      <div class="rolagem"><table class="tabela"><thead><tr><th>Data</th><th>Página</th><th>Novos</th><th></th></tr></thead><tbody>
      ${items.map((a) => `<tr><td>${a.date.split('-').reverse().join('/')}${a.seen ? '' : ' <span class="contador">novo</span>'}</td><td><b>${esc(a.page_name || '—')}</b></td><td><b>${a.count}</b></td>
        <td>${a.page_id ? `<a href="https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${encodeURIComponent(a.page_id)}" target="_blank" rel="noopener noreferrer">ver anúncios</a>` : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
  },
  async registro() {
    const { items } = await api('/api/runs');
    if (!items.length) return '<div class="vazio-lista">Nenhuma execução ainda.</div>';
    const ic = { ok: '<span class="tag-ok">✓ ok</span>', parcial: '<span class="tag-warn">⚠ parcial</span>', erro: '<span class="tag-bad">✗ erro</span>', rodando: '⏳ rodando' };
    return `<p class="sutil">Coleta automática às 10:00 (Brasília), resumo às 10:05 e nova tentativa às 10:30 se falhar.</p>
      ${items.map((r) => `<div class="painel"><div class="linha" style="justify-content:space-between">
        <b>${diaRel(r.started_at)} ${horaBR(r.started_at)} · ${esc(r.kind)}</b>${ic[r.status] || esc(r.status)}</div>
        <div class="sutil">${r.ads_found ?? 0} anúncio(s) em português · ${r.requests ?? 0} requisição(ões)${r.finished_at ? ` · terminou ${horaBR(r.finished_at)}` : ''}</div>
        ${r.error ? `<p class="tag-bad">${esc(r.error)}</p>` : ''}
        ${r.log?.length ? `<details><summary class="sutil">ver detalhes</summary><pre class="log">${esc(r.log.join('\n'))}</pre></details>` : ''}
      </div>`).join('')}`;
  },
  async config() {
    const s = await api('/api/settings');
    const cfg = s.settings;
    const sec = s.secrets;
    const tk = s.token;
    const { items: ign } = await api('/api/ignored');
    const tokenStatus = !sec.meta_token.configured ? '<span class="tag-bad">não configurado</span>'
      : tk?.valid === false ? `<span class="tag-bad">inválido: ${esc(tk.error || '')}</span>`
        : tk?.never_expires ? '<span class="tag-ok">válido (não expira)</span>'
          : tk?.days_left != null ? `<span class="${tk.days_left <= 7 ? 'tag-warn' : 'tag-ok'}">válido · expira em ${tk.days_left} dia(s) (${dataBR(tk.expires_at)})</span>`
            : '<span class="tag-ok">configurado</span>';
    const segredo = (nome, rotulo, ajuda) => `<div class="campo"><span><b>${rotulo}</b> ${sec[nome].configured ? `<span class="tag-ok">✓ ${esc(sec[nome].last4)}</span> <span class="sutil">(${esc(sec[nome].source)})</span>` : '<span class="sutil">não configurado</span>'}</span>
      ${sec[nome].source === 'variável de ambiente' ? `<span class="sutil">Definido pela variável ${esc(sec[nome].env)} no servidor.</span>` : `<div class="linha"><input type="password" autocomplete="off" data-segredo="${nome}" placeholder="Cole aqui"><button class="botao" type="button" data-salvar-segredo="${nome}">Salvar</button>${sec[nome].configured ? `<button class="botao perigo" type="button" data-apagar-segredo="${nome}">Apagar</button>` : ''}</div>`}
      ${ajuda ? `<span class="sutil">${ajuda}</span>` : ''}</div>`;
    const paisesCheck = (campo, sel) => Object.entries(PAISES).map(([c, n]) => `<label class="check"><input type="checkbox" data-pais="${campo}" value="${c}" ${sel.includes(c) ? 'checked' : ''}> ${esc(n)} (${c})</label>`).join('');

    return `
    <div class="painel"><h2>🔑 Token da Meta (Ad Library API)</h2>
      <p>Situação: ${tokenStatus}</p>
      ${segredo('meta_token', 'Token de acesso', 'Fica guardado só no servidor e nunca aparece na tela. Recomendado: token de longa duração (60 dias) ou de usuário do sistema (não expira).')}
      <button class="botao" type="button" id="btn-checar-token">Verificar token agora</button>
      ${segredo('meta_app_secret', 'App Secret (opcional)', 'Com META_APP_ID + App Secret o painel troca tokens curtos por tokens de 60 dias automaticamente.')}
    </div>

    <div class="painel"><h2>▶️ Ações</h2>
      <div class="linha">
        <button class="botao primario" type="button" id="btn-coletar">Coletar agora</button>
        <button class="botao" type="button" id="btn-previa">Prévia do resumo diário</button>
        <button class="botao" type="button" id="btn-teste-resumo">Enviar resumo de teste</button>
      </div>
      <pre class="log" id="previa-resumo" hidden></pre>
    </div>

    <div class="painel"><h2>🔎 Busca</h2>
      <div class="campo"><b>Palavras-chave (uma por linha)</b><textarea id="c-keywords" rows="8">${esc((cfg.keywords || []).join('\n'))}</textarea></div>
      <div class="campo"><b>Países monitorados</b>${paisesCheck('countries', cfg.countries || [])}</div>
      <div class="campo"><b>Páginas de 100 resultados por busca</b><input type="number" id="c-max_pages_per_query" min="1" max="20" value="${esc(cfg.max_pages_per_query)}"></div>
      <div class="campo"><b>Pausa entre requisições (ms)</b><input type="number" id="c-request_pause_ms" min="300" max="10000" value="${esc(cfg.request_pause_ms)}"><span class="sutil">Aumente se aparecerem erros de limite da Meta.</span></div>
      <label class="check"><input type="checkbox" id="c-portuguese_heuristic" ${cfg.portuguese_heuristic ? 'checked' : ''}> Aceitar anúncios sem idioma informado quando o texto parecer português</label>
      <div class="campo"><b>Versão da Graph API</b><input type="text" id="c-graph_version" value="${esc(cfg.graph_version)}"></div>
    </div>

    <div class="painel"><h2>🛟 Plano B — Apify (Suíça e Reino Unido)</h2>
      <p class="sutil">A API oficial só traz anúncios comuns de países da UE. Para CH e GB, ligue um “actor” do Apify que lê a Biblioteca de Anúncios. Respeite os termos de uso da Meta e do Apify. Custo cobrado pelo Apify.</p>
      <label class="check"><input type="checkbox" id="c-apify_enabled" ${cfg.apify_enabled ? 'checked' : ''}> Ligar coleta via Apify</label>
      ${segredo('apify_token', 'Token do Apify', '')}
      <div class="campo"><b>Países via Apify</b>${paisesCheck('apify_countries', cfg.apify_countries || [])}</div>
      <div class="campo"><b>Actor</b><input type="text" id="c-apify_actor" value="${esc(cfg.apify_actor)}"></div>
      <div class="campo"><b>Máximo de anúncios por execução</b><input type="number" id="c-apify_max_items" value="${esc(cfg.apify_max_items)}"></div>
      <div class="campo"><b>Campos extras do input (JSON, opcional)</b><textarea id="c-apify_input_extra" rows="3" placeholder='{"scrapeAdDetails": false}'>${esc(cfg.apify_input_extra)}</textarea></div>
    </div>

    <div class="painel"><h2>🤖 IA e transcrição</h2>
      <label class="check"><input type="checkbox" id="c-ai_enabled" ${cfg.ai_enabled ? 'checked' : ''}> Analisar automaticamente o Top 10 com IA (Claude)</label>
      ${segredo('anthropic_key', 'Chave da Anthropic (Claude)', '')}
      <div class="campo"><b>Modelo</b><input type="text" id="c-ai_model" value="${esc(cfg.ai_model)}"></div>
      <label class="check"><input type="checkbox" id="c-transcription_enabled" ${cfg.transcription_enabled ? 'checked' : ''}> Transcrever os primeiros 30s dos vídeos do Top 10</label>
      ${segredo('elevenlabs_key', 'Chave da ElevenLabs (transcrição)', '')}
      <div class="campo"><b>Modelo de transcrição</b><input type="text" id="c-transcription_model" value="${esc(cfg.transcription_model)}"></div>
    </div>

    <div class="painel"><h2>📬 Resumo diário (10:05) e alertas</h2>
      <div class="campo"><b>Enviar por</b><select id="c-digest_channel">
        ${['nenhum', 'email', 'telegram', 'ambos'].map((c) => `<option value="${c}" ${cfg.digest_channel === c ? 'selected' : ''}>${{ nenhum: 'Não enviar', email: 'E-mail', telegram: 'Telegram', ambos: 'E-mail e Telegram' }[c]}</option>`).join('')}
      </select></div>
      <div class="campo"><b>E-mail de destino</b><input type="email" id="c-digest_email_to" value="${esc(cfg.digest_email_to)}"><span class="sutil">${s.smtp_set ? 'SMTP configurado no servidor ✓' : 'Para e-mail, defina SMTP_HOST, SMTP_USER e SMTP_PASS no servidor.'}</span></div>
      ${segredo('telegram_bot_token', 'Token do bot do Telegram', 'Crie um bot com o @BotFather.')}
      <div class="campo"><b>Chat ID do Telegram</b><input type="text" id="c-telegram_chat_id" value="${esc(cfg.telegram_chat_id)}"><span class="sutil">Mande uma mensagem ao bot e veja o ID com o @userinfobot.</span></div>
      <div class="campo"><b>Alertar quando uma página lançar N+ anúncios no mesmo dia</b><input type="number" id="c-alert_threshold" min="2" max="50" value="${esc(cfg.alert_threshold)}"></div>
    </div>

    <div class="painel"><h2>🙈 Páginas ignoradas</h2>
      <p class="sutil">Anúncios dessas páginas não entram no radar (ex.: a sua própria página). Use o nome exato ou o ID da página.</p>
      <ul class="lista-simples">${ign.map((i) => `<li>${esc(i.value)} <button class="mais perigo" type="button" data-remover-ignorada="${i.id}">remover</button></li>`).join('') || '<li class="sutil">nenhuma</li>'}</ul>
      <div class="linha"><input type="text" id="nova-ignorada" placeholder="Nome ou ID da página"><button class="botao" type="button" id="btn-ignorar">Adicionar</button></div>
    </div>

    <div class="painel"><button class="botao primario" type="button" id="btn-salvar-config" style="width:100%">Salvar configurações</button>
      <p class="sutil">${s.panel_password_set ? '🔒 Painel protegido por senha.' : '⚠️ Defina PANEL_PASSWORD no servidor para proteger o painel com senha.'}</p>
    </div>`;
  },
};

async function render(aba = abaAtual) {
  abaAtual = aba;
  $$('.abas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === aba)));
  $('#filtros').hidden = ['historico', 'favoritos', 'alertas', 'registro', 'config'].includes(aba);
  conteudo.innerHTML = '<div class="carregando">Carregando…</div>';
  try {
    conteudo.innerHTML = await ABAS[aba]();
  } catch (e) {
    conteudo.innerHTML = `<div class="vazio-lista tag-bad">Erro: ${esc(e.message)}</div>`;
  }
  history.replaceState(null, '', `#${aba}`);
}

// ---------- status no topo ----------
async function atualizarStatus() {
  try {
    const s = await api('/api/status');
    const el = $('#status');
    el.className = 'status';
    if (s.running) {
      el.classList.add('rodando');
      el.textContent = '⏳ Coletando anúncios agora… isso pode levar alguns minutos.';
      setTimeout(atualizarStatus, 8000);
    } else if (!s.last_run) {
      el.textContent = `Nenhuma coleta ainda · próxima automática às ${s.schedule.RUN_AT} (Brasília)`;
    } else if (s.last_run.status === 'erro') {
      el.classList.add('erro');
      el.textContent = `✗ Última atualização falhou (${diaRel(s.last_run.started_at)} ${horaBR(s.last_run.started_at)}): ${s.last_run.error || 'erro'}${s.now.hhmm < s.schedule.RETRY_AT ? ` · nova tentativa às ${s.schedule.RETRY_AT}` : ''}`;
    } else {
      el.classList.add('ok');
      el.textContent = `✓ Última atualização: ${diaRel(s.last_run.finished_at || s.last_run.started_at)} ${horaBR(s.last_run.finished_at || s.last_run.started_at)}${s.last_run.status === 'parcial' ? ' (parcial)' : ''} · ${s.active_ads} anúncios ativos`;
    }
    const aviso = $('#aviso-token');
    const t = s.token;
    if (!s.meta_token_configured) { aviso.hidden = false; aviso.textContent = '🔑 Token da Meta não configurado — vá em Configurações.'; }
    else if (t?.valid === false) { aviso.hidden = false; aviso.textContent = `🔑 Token da Meta inválido: ${t.error || ''}. Cole um novo em Configurações.`; }
    else if (t?.warning) { aviso.hidden = false; aviso.textContent = `🔑 ${t.warning}`; }
    else aviso.hidden = true;
    const b = $('#badge-alertas');
    b.hidden = !s.unseen_alerts;
    b.textContent = s.unseen_alerts || '';
    if (atualizarStatus.estavaRodando && !s.running) render();
    atualizarStatus.estavaRodando = s.running;
  } catch (e) {
    $('#status').textContent = `Sem conexão com o servidor (${e.message})`;
  }
}

// ---------- eventos ----------
let favPendente = null;
conteudo.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button, [data-ir]');
  if (!btn) return;
  const card = btn.closest('.cartao');
  const id = card?.dataset.id;
  const a = id && cacheAnuncios.get(id);
  try {
    if (btn.dataset.ir) return render(btn.dataset.ir);
    switch (btn.dataset.acao) {
      case 'mais': {
        const t = $('.texto', card);
        t.classList.toggle('aberto');
        btn.textContent = t.classList.contains('aberto') ? 'mostrar menos' : 'ver texto completo';
        return;
      }
      case 'copiar': {
        const txt = [a.title, a.body, a.description, a.cta && `[${a.cta}]`].filter(Boolean).join('\n\n');
        await navigator.clipboard.writeText(txt);
        return toast('Texto copiado ✓');
      }
      case 'favoritar': {
        favPendente = a;
        $('#nota-texto').value = a.favorite?.note || '';
        $('#dlg-nota').showModal();
        return;
      }
      case 'analisar': {
        btn.disabled = true; btn.textContent = '🤖 analisando…';
        const novo = await api(`/api/ad/${id}/analyze`, { method: 'POST' });
        card.outerHTML = cartao({ ...a, ...novo, analysis: novo.analysis });
        return toast('Análise pronta ✓');
      }
      case 'transcrever': {
        btn.disabled = true; btn.textContent = '🎙️ transcrevendo…';
        const novo = await api(`/api/ad/${id}/transcribe`, { method: 'POST' });
        card.outerHTML = cartao({ ...a, transcript: novo.transcript });
        return toast('Transcrição pronta ✓');
      }
      default: break;
    }
    if (btn.dataset.ignorar) {
      if (!confirm(`Ignorar a página “${btn.dataset.nome}”? Os anúncios dela saem do radar.`)) return;
      await api('/api/ignored', { method: 'POST', body: { value: btn.dataset.ignorar } });
      toast('Página ignorada'); return render();
    }
    if (btn.dataset.salvarSegredo) {
      const nome = btn.dataset.salvarSegredo;
      const input = $(`[data-segredo="${nome}"]`);
      if (!input.value.trim()) return toast('Cole o valor antes de salvar');
      btn.disabled = true;
      const r = await api(`/api/secrets/${nome}`, { method: 'PUT', body: { value: input.value } });
      input.value = '';
      toast(r.note || 'Salvo no servidor ✓', 4000);
      atualizarStatus(); return render('config');
    }
    if (btn.dataset.apagarSegredo) {
      if (!confirm('Apagar este segredo do servidor?')) return;
      await api(`/api/secrets/${btn.dataset.apagarSegredo}`, { method: 'PUT', body: { value: '' } });
      toast('Apagado'); return render('config');
    }
    if (btn.dataset.removerIgnorada) {
      await api(`/api/ignored/${btn.dataset.removerIgnorada}`, { method: 'DELETE' });
      return render('config');
    }
    switch (btn.id) {
      case 'btn-checar-token': {
        const t = await api('/api/token/check', { method: 'POST' });
        toast(t.valid ? `Token válido${t.days_left != null ? ` · expira em ${t.days_left} dia(s)` : ''}` : `Token com problema: ${t.error || 'inválido'}`, 4000);
        atualizarStatus(); return render('config');
      }
      case 'btn-coletar': {
        const r = await api('/api/run', { method: 'POST' });
        toast(r.started ? 'Coleta iniciada — acompanhe no topo da tela' : r.message, 4000);
        return atualizarStatus();
      }
      case 'btn-previa': {
        const res = await fetch('/api/digest/preview');
        const pre = $('#previa-resumo');
        pre.textContent = await res.text();
        pre.hidden = false; return;
      }
      case 'btn-teste-resumo': {
        await api('/api/digest/test', { method: 'POST' });
        return toast('Resumo enviado ✓');
      }
      case 'btn-ignorar': {
        const v = $('#nova-ignorada').value.trim();
        if (!v) return;
        await api('/api/ignored', { method: 'POST', body: { value: v } });
        return render('config');
      }
      case 'btn-salvar-config': {
        const body = {};
        $$('[id^="c-"]').forEach((el) => {
          const k = el.id.slice(2);
          body[k] = el.type === 'checkbox' ? el.checked : el.value;
        });
        body.countries = $$('[data-pais="countries"]:checked').map((x) => x.value);
        body.apify_countries = $$('[data-pais="apify_countries"]:checked').map((x) => x.value);
        await api('/api/settings', { method: 'PUT', body });
        toast('Configurações salvas ✓');
        return render('config');
      }
      default: break;
    }
  } catch (e) {
    toast(`Erro: ${e.message}`, 5000);
    if (btn.disabled) { btn.disabled = false; }
  }
});

$('#dlg-nota').addEventListener('close', async () => {
  const dlg = $('#dlg-nota');
  if (!favPendente) return;
  const a = favPendente;
  favPendente = null;
  try {
    if (dlg.returnValue === 'salvar') {
      await api(`/api/favorites/${a.id}`, { method: 'POST', body: { note: $('#nota-texto').value } });
      toast('Salvo nos favoritos ⭐');
    } else if (a.favorite && dlg.returnValue === 'cancelar' && confirm('Remover dos favoritos?')) {
      await api(`/api/favorites/${a.id}`, { method: 'DELETE' });
      toast('Removido dos favoritos');
    } else return;
    render();
  } catch (e) { toast(`Erro: ${e.message}`); }
});

$$('.abas button').forEach((b) => b.addEventListener('click', () => render(b.dataset.aba)));
['#f-pais', '#f-formato', '#f-nicho'].forEach((s) => $(s).addEventListener('change', () => render()));
$('#status').addEventListener('click', () => render('registro'));
$('#btn-tema').addEventListener('click', () => {
  const novo = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
  document.documentElement.dataset.tema = novo;
  localStorage.setItem('tema', novo);
  $('#btn-tema').textContent = novo === 'escuro' ? '☀️' : '🌙';
});

// ---------- início ----------
(async function iniciar() {
  $('#btn-tema').textContent = document.documentElement.dataset.tema === 'escuro' ? '☀️' : '🌙';
  try {
    const m = await api('/api/meta');
    PAISES = m.countries; NICHOS = m.niches;
    $('#f-pais').insertAdjacentHTML('beforeend', Object.entries(PAISES).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join(''));
    $('#f-nicho').insertAdjacentHTML('beforeend', Object.entries(NICHOS).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join(''));
  } catch { /* segue */ }
  const inicial = location.hash.slice(1);
  render(ABAS[inicial] ? inicial : 'top');
  atualizarStatus();
  setInterval(atualizarStatus, 60000);
})();
