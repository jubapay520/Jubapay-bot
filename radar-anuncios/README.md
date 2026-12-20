# 🔮 Radar de Anúncios – Tarô & Espiritualidade

Painel web que **todo dia às 10:00 (horário de Brasília)** busca na Biblioteca de Anúncios da Meta os anúncios
de concorrentes **ativos agora** em português (Suíça, Alemanha, Luxemburgo, França, Reino Unido e Bélgica)
e mostra o **Top 10** com mais sinais de que estão dando resultado.

> Serve para se **inspirar** em formatos, ganchos e textos — não para copiar.

---

## O que ele faz

| Recurso | Como funciona |
|---|---|
| **Coleta diária 10:00** | Agendador no servidor, fuso `America/Sao_Paulo` (não depende do navegador aberto). |
| **Nova tentativa 10:30** | Se a coleta das 10:00 falhar, tenta de novo sozinho. Se o servidor estava desligado às 10:00, coleta ao ligar. |
| **Resumo 10:05** | Top 3 + anúncios novos + quem saiu do ar + alertas, por **e-mail** e/ou **Telegram**. |
| **Top 10 com pontuação** | Dias no ar (peso maior, bônus a partir de 30 dias) + variações da mesma página com o mesmo texto + alcance na UE + bônus por vários países. Mostra o porquê: *“no ar há 47 dias · 6 variações · alcance 120 mil”*. |
| **Cartão completo** | Posição, pontos, prévia (imagem/vídeo), selo **VÍDEO / VSL (+60s) / FOTO / CARROSSEL**, página no Facebook e Instagram, quem paga, texto completo, título, CTA, países, plataformas, idade, data de início e “no ar há X dias”, botões **Ver na Biblioteca de Anúncios** e **Copiar texto**. |
| **Filtros** | País, formato (vídeo/VSL, foto, carrossel) e nicho (tarô, sensitiva, espírita, amarração). |
| **Abas** | Top 10 · Novos hoje (últimas 24h) · Veteranos (+30 dias) · Páginas (ranking de concorrentes) · Histórico (subiu/caiu/saiu) · Favoritos · Alertas · Registro · Configurações. |
| **Análise com IA** | Para cada anúncio do Top 10: gancho dos 3 primeiros segundos, promessa, CTA e uma ideia de versão própria (Claude, da Anthropic). |
| **Transcrição** | Primeiros 30s dos vídeos/VSL (ElevenLabs), quando o vídeo está disponível. |
| **Alertas** | Quando um concorrente lança 3+ anúncios novos no mesmo dia. |
| **Páginas ignoradas** | A “Sensitiva Valentina” já vem ignorada. Dá para adicionar outras. |
| **Favoritos com notas** | Seu arquivo de referências (continua lá mesmo se o anúncio sair do ar). |
| **Celular e modo escuro** | Layout mobile-first; botão 🌙/☀️ no topo. |
| **Registro visível** | “✓ Última atualização: hoje 10:02” ou o erro, no topo do painel. |

---

## Passo a passo para publicar

### 1. Gerar o token da Meta (Ad Library API)

1. **Confirme sua identidade** na Meta: acesse <https://www.facebook.com/ID> e conclua a verificação
   (é exigida para usar a API da Biblioteca de Anúncios). Pode levar alguns dias.
2. Acesse <https://www.facebook.com/ads/library/api> e aceite os termos.
3. Entre em <https://developers.facebook.com/apps> → **Criar app** → tipo **“Outro” / “Empresa”** → dê um nome (ex.: “Radar Anúncios”).
4. Abra o **Graph API Explorer**: <https://developers.facebook.com/tools/explorer/>
   - Em “Aplicativo da Meta”, escolha o app que você criou.
   - Clique em **Gerar token de acesso** (token de usuário). Não precisa marcar permissões extras.
5. Esse token dura ~1–2 horas. Para durar **~60 dias**:
   - Abra o **Depurador de token**: <https://developers.facebook.com/tools/debug/accesstoken/>
   - Cole o token → **Depurar** → **Estender token de acesso** → copie o novo token.
   - *(Alternativa automática: cadastre `META_APP_ID` e `META_APP_SECRET` no servidor — o painel troca tokens curtos por longos sozinho.)*
6. O painel avisa no topo quando faltarem **7 dias ou menos** para o token expirar. Aí é só repetir o passo 5.

> 💡 Para nunca expirar: use um **token de usuário do sistema** do Gerenciador de Negócios
> (Configurações do negócio → Usuários do sistema → Gerar token, selecionando o app).

### 2. Publicar o servidor (recomendado: Railway)

O app precisa ficar **ligado 24h** (para o agendador das 10:00) e de um **disco persistente** (para o banco com o histórico).

**Railway** (≈ US$ 5/mês):

1. Crie conta em <https://railway.app> e clique em **New Project → Deploy from GitHub repo** → escolha este repositório.
2. Em **Settings → Root Directory**, coloque `radar-anuncios`. O Railway detecta o `Dockerfile` sozinho.
3. Em **Variables**, adicione no mínimo:
   - `PANEL_PASSWORD` = uma senha forte (é a senha para abrir o painel)
   - `SECRET_KEY` = uma frase longa e aleatória
   - `META_ACCESS_TOKEN` = o token do passo 1 *(ou deixe vazio e cole pela tela de Configurações)*
   - `PUBLIC_URL` = o endereço do painel (aparece no resumo diário)
4. Em **Volumes**, crie um volume montado em **`/data`** (é onde fica o banco de dados).
5. Em **Settings → Networking**, clique em **Generate Domain** para ganhar um endereço `https://…up.railway.app`.
6. Abra o endereço, digite a senha (o usuário pode ser qualquer coisa) e pronto.

**Outras opções:**
- **Render**: “New Web Service” → Docker → Root Directory `radar-anuncios` → plano pago *Starter* (o gratuito “dorme” e não tem disco) → adicione um **Disk** montado em `/data` → mesmas variáveis.
- **VPS própria** (Hetzner, DigitalOcean, Contabo…):
  ```bash
  git clone <este repositório> && cd <repo>/radar-anuncios
  cp .env.example .env   # edite e preencha
  docker build -t radar . && docker run -d --restart=always -p 80:3000 --env-file .env -v radar-dados:/data radar
  ```
  Ou sem Docker: Node 22.13+, `npm ci && npm start` (mantenha rodando com `pm2`). Instale o `ffmpeg` para o selo VSL e a transcrição.

> **Hospedagem que “dorme”?** Defina `CRON_SECRET` e crie, em <https://cron-job.org>, uma chamada diária às
> 10:00 (America/Sao_Paulo) para `https://SEU-ENDERECO/api/cron/run?key=SEU_CRON_SECRET`.
> Mesmo assim, o painel já faz uma coleta de recuperação sempre que liga depois das 10:00.

### 3. Onde colar o token

- **Opção A (mais segura):** variável de ambiente `META_ACCESS_TOKEN` na hospedagem (passo 2.3).
- **Opção B (mais prática):** no painel, aba **⚙️ Configurações → Token da Meta** → cole → **Salvar**.
  O token é validado na hora, fica guardado **só no servidor** (criptografado com `SECRET_KEY`) e **nunca é exibido** —
  a tela mostra apenas os 4 últimos caracteres e a data de expiração.

Depois clique em **▶️ Coletar agora** para a primeira coleta (leva alguns minutos). A partir daí é automático todo dia.

### 4. Extras (opcionais)

| Recurso | O que configurar |
|---|---|
| **Análise com IA** | `ANTHROPIC_API_KEY` (crie em <https://console.anthropic.com> → API Keys). Modelo padrão: `claude-opus-5-5`; se o modelo recusar algum anúncio, a API tenta um modelo alternativo automaticamente. |
| **Transcrição dos vídeos** | `ELEVENLABS_API_KEY` (<https://elevenlabs.io> → Profile → API Keys). |
| **Resumo no Telegram** | Crie um bot com o **@BotFather**, cole o token em Configurações, mande “oi” ao bot e pegue seu Chat ID com o **@userinfobot**. Escolha “Telegram” em *Enviar por*. |
| **Resumo por e-mail** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (ex.: Gmail com “senha de app”, Brevo, Mailgun) + e-mail de destino em Configurações. |
| **Plano B (Suíça / Reino Unido)** | A API oficial só traz anúncios comuns de países da **UE**. Para CH e GB, ligue o Apify em Configurações e cole o `APIFY_TOKEN` (<https://console.apify.com/settings/integrations>). Actor padrão: `curious_coder~facebook-ads-library-scraper` (pode trocar). Custo cobrado pelo Apify; respeite os termos de uso da Meta e do Apify. |

Use **Prévia do resumo diário** e **Enviar resumo de teste** (em Configurações) para conferir.

---

## Como a pontuação funciona

A Meta não divulga cliques nem gasto de anúncios comuns, então o ranking usa sinais públicos (0–100 pontos):

| Sinal | Pontos |
|---|---|
| Dias no ar (até 120 dias) | até 45 |
| Bônus: 30+ dias no ar (forte sinal de lucro) | +10 |
| Variações da mesma página com o mesmo texto (escalando) | até 20 |
| Alcance na UE (`eu_total_reach`, escala logarítmica) | até 15 |
| Roda em vários países da lista | até 10 |

Anúncios da mesma página com o mesmo texto viram **um único cartão** (sem duplicados), contando como variações.

---

## Limites e cuidados

- **Limites da API:** paginação por cursor, pausa entre chamadas (configurável), leitura dos cabeçalhos de uso da Meta
  (pausa automática acima de 80%) e espera/retentativa nos erros de limite. Mídia e análises ficam em cache por anúncio.
- **Prévia do criativo:** a API não entrega imagem/vídeo; o servidor lê o snapshot da Biblioteca de Anúncios para extrair
  a prévia, o CTA e o Instagram. Se a Meta mudar o formato, o cartão mostra “abrir na Biblioteca de Anúncios”.
  Os links de mídia da Meta expiram — o painel renova os do Top 30 a cada 2 dias.
- **Instagram:** quando a Meta não informa o perfil, o botão “achar no Instagram” abre uma busca pelo nome da página.
- **Primeiro dia:** na primeira coleta todo anúncio é “novo”; por isso a aba *Novos hoje* e os alertas só passam a valer no dia seguinte.
- **Segurança:** defina `PANEL_PASSWORD`. Tokens nunca vão para o navegador; os links da Biblioteca exibidos não levam token.

---

## Rodar no seu computador

```bash
cd radar-anuncios
npm install
cp .env.example .env      # preencha pelo menos META_ACCESS_TOKEN (ou cole no painel)
npm start                 # abre em http://localhost:3000
npm run coletar           # roda uma coleta agora, pelo terminal
npm test                  # testes automáticos
```

Quer só ver a tela, sem token? `DATA_DIR=./data-demo npm run demo && DATA_DIR=./data-demo npm start`
(carrega dados **fictícios** de exemplo).

### Estrutura

```
radar-anuncios/
├─ src/
│  ├─ server.js      API do painel, senha, rotas
│  ├─ scheduler.js   10:00 coleta · 10:05 resumo · 10:30 nova tentativa (America/Sao_Paulo)
│  ├─ pipeline.js    coleta → filtro pt → deduplicação → mídia → ranking → histórico → IA → alertas
│  ├─ meta.js        Ad Library API (ads_archive), limites, token
│  ├─ apify.js       plano B (Suíça / Reino Unido)
│  ├─ media.js       prévia, formato, duração do vídeo (VSL)
│  ├─ scoring.js     pontuação do Top 10
│  ├─ ai.js          análise com Claude
│  ├─ transcribe.js  transcrição dos 30s iniciais
│  ├─ notify.js      resumo por e-mail / Telegram
│  ├─ repo.js, db.js, config.js, util.js
├─ public/           painel (HTML/CSS/JS, mobile-first, modo escuro)
├─ test/             testes
├─ Dockerfile, .env.example
```

Variáveis de horário (`RUN_AT`, `DIGEST_AT`, `RETRY_AT`) e páginas ignoradas iniciais (`IGNORE_PAGES`) podem ser
ajustadas no `.env`. Versão da Graph API: `META_GRAPH_VERSION` (padrão `v24.0`; troque quando a Meta lançar uma nova).
