# Prompt para recriar o "Estúdio VSL"

Copie tudo abaixo da linha e cole no assistente.

---

Você é um desenvolvedor front-end sênior. Crie um web app completo chamado **Estúdio VSL**, que monta vídeos de vendas curtos (VSL) no formato vertical, direto no celular (iPhone, no Safari ou no Chrome), sem servidor de vídeo. Entregue **um único arquivo HTML** com todo o CSS e JS dentro, funcionando offline depois de carregado. Não use frameworks. Pode usar Google Fonts.

## 1. Para quem e para quê

- Público: uma pessoa que faz anúncios de VSL para Instagram/TikTok (nichos: amor, traição, reconquista, saúde, doenças, finanças), sempre terminando com uma chamada "Me chama agora no WhatsApp".
- Hoje ela gasta ~2 horas por vídeo. O app deve reduzir para ~10 minutos.
- Formato do vídeo de referência: imagem/cena ocupando ~68% de cima da tela com degradê para preto, legenda branca grande em CAIXA ALTA na parte de baixo (fonte tipo Montserrat Black), narração, e no final um ícone do WhatsApp + texto "ME CHAMA AGORA NO WHATSAPP" + setas azuis piscando para baixo.

## 2. Visual do app

- Tema escuro único, estilo app de edição (fundo #0A0C11, painéis #131722, destaque azul #2F8CFF, verde #25D366 para ações de exportar).
- Fontes: Montserrat (títulos e legendas do vídeo), Manrope (interface).
- Mobile-first: margem lateral 16px, botões grandes, inputs com fonte 16px (para o iPhone não dar zoom).
- Prévia do vídeo (canvas 9:16) sempre no topo do editor, com botão play/pause, barra de rolagem do tempo e tempo atual/total. Um botão "▢" liga uma guia vermelha mostrando a área que o Instagram/TikTok cobre (faixa de baixo ~20%, coluna direita, faixa de cima).

## 3. Telas

### 3.1 Tela inicial (projetos)
- Card "+ Novo projeto" com campo de nome e botão "Criar e começar a editar".
- Botão "🖼 Minha galeria de fotos".
- Lista "Seus projetos": miniatura (quadro capturado do vídeo), nome, "editado há X min", nº de cenas, duração. Ações: Abrir, Renomear, Duplicar, Apagar (pede segundo toque para confirmar).
- Tudo salvo automaticamente. Mostrar status de salvamento ("✓ Salvo automaticamente às 14:32" ou aviso se o armazenamento estiver cheio).
- Importante: a lista de projetos deve ser **relida do armazenamento antes de cada alteração** (duas abas abertas não podem apagar projetos uma da outra). Ao abrir, recuperar projetos cujos dados existem mas sumiram da lista.

### 3.2 Editor: dois modos
Seletor no topo: **Modo fácil** (padrão) e **Modo completo**. O app lembra a escolha.

**Modo fácil**: um card guiado com 5 passos e botões grandes, cada passo mostrando status (pílulas):
1. Roteiro: escolher assunto, ver um roteiro pronto, 🔄 trocar, "Usar este", ou editar o texto.
2. Voz: "Enviar a narração", "Tirar a voz de um vídeo", "Sem voz: só texto e música".
3. Fotos: "Completar fotos automaticamente", "Enviar fotos do celular", "Escolher da Minha galeria", "Copiar pedido de imagens para o ChatGPT".
4. Visual: "Aplicar meu estilo padrão", "Efeitos e movimentos automáticos", formato 9:16/4:5, chaves "Som de estúdio" e "Destacar palavras-chave".
5. Exportar: mostra o painel de exportação.

**Modo completo**: 5 abas: 1 Roteiro, 2 Cenas, 3 Áudio, 4 Estilo, 5 Exportar (detalhadas abaixo). Botão "↶ Desfazer" no topo (até 25 passos, cobrindo apagar/mover cena, tirar foto, trocar áudio, aplicar roteiro, etc.).

## 4. Aba Roteiro

- Textarea: **cada linha = uma cena**. A última linha é a chamada final.
- **Roteiros prontos por assunto**: 6 assuntos (Amor, Traição, Reconquista, Saúde, Doenças, Finanças), **50 roteiros diferentes por assunto**, botão 🔄 "Outro texto", ← anterior, contador "Texto 7 de 50", "Usar este roteiro", "Copiar". Monte os roteiros combinando bancos de frases escritas à mão por assunto: 25 ganchos, 10 frases de dor, 10 de curiosidade ("algo escondido"), 8 promessas, 6 de urgência, 5 chamadas para o WhatsApp; 3 estruturas de ordem diferentes; garantir 50 combinações únicas.
  - Saúde/Doenças/Finanças: nunca prometer cura ou ganho garantido. Doenças inclui a linha "Isso não substitui o seu médico: continue o seu tratamento." Mostrar aviso sobre regras de anúncio.
- **Banco de frases** por categoria (Gancho, Dor, Curiosidade, Promessa, Urgência, Chamada): tocar insere a frase abaixo da linha do cursor.
- **Versões de gancho (teste A/B)**: detectar o assunto do roteiro, listar ganchos, escolher até 4 → criar cópias do projeto ("Nome · Gancho B/C/D/E"; o original vira "Gancho A") trocando só a primeira linha. Avisar que a narração precisa ser regravada.
- **Fazer tudo com IA** (opcional, se você tiver uma API de texto): gera roteiro + clima por cena + efeito sonoro por cena + prompts de imagem em JSON, aplica tudo, gera trilha e monta o vídeo.

## 5. Aba Cenas

- Para cada cena: número, tempo de início, ▶ ver cena, ↑ ↓ mover, ✕ apagar, textarea do texto, select de efeito sonoro, select de movimento de câmera, select de entrada (transição), tempo extra (só sem narração: +0,5 a +3 s).
- **Várias fotos/vídeos por cena** (o tempo da cena é dividido entre elas). Miniaturas com ✕; tocar na miniatura alterna o enquadramento (centro / topo / baixo).
- "Encher as cenas vazias" (escolher várias fotos, entram na ordem), "+ fotos" por cena, "🖼 galeria" por cena, "+ Nova cena".
- **Completar fotos automaticamente**: foto em toda cena vazia e uma foto nova a cada ~3,5 s em cenas longas (máx. 3 por cena), escolhendo da galeria pela etiqueta mais parecida com o texto/clima da cena, sem repetir a mesma foto em cenas vizinhas, tratando cópias do mesmo arquivo como uma só. **Ignorar automaticamente**: prints de tela (proporção altura/largura entre 2,08 e 2,25), vídeos com mais de 15 s, arquivos que não abrem, e itens marcados "não usar no automático". Nunca colocar uma imagem que não decodifica.
- **Prompts de imagem** sempre visíveis por cena (editáveis), gerados localmente a partir da frase, do clima e de "Personagens" + "Estilo" (foto realista de cinema, P&B dramático, noturno neon, ilustração). Botão "Copiar pedido de todas as imagens" monta um texto único para o ChatGPT ("Crie N imagens 9:16, uma por vez, mesmos personagens, sem texto…").
- Vídeos funcionam como fotos (tocam em loop durante a cena, mudos, com opção de usar o som).

## 6. Minha galeria

- Toda foto/vídeo usada em uma cena entra automaticamente com etiqueta automática (clima + palavras-chave da cena). Também dá para enviar lotes com uma etiqueta.
- Folha (bottom sheet) com busca por etiqueta (sem acentos), grade de miniaturas 9:16, modo **Escolher** (seleção numerada na ordem → "Adicionar na cena N" ou "Encher as cenas vazias") e modo **Organizar** (editar etiqueta, "Tirar da galeria" que não apaga dos projetos, "Não usar no automático"). Itens fora do automático mostram o motivo.
- Miniaturas geradas uma vez (180×320) e guardadas.

## 7. Aba Áudio

- Enviar narração (áudio ou vídeo; extrair o som), gravar pelo microfone quando permitido.
- Forma de onda desenhada no canvas, com as palavras (traços amarelos) e o início de cada cena (linhas brancas numeradas). **Arrastar uma linha** muda o início da cena; tocar numa linha mostra "−0,1 s / +0,1 s / ▶ Ouvir"; "Zerar ajustes manuais".
- Editar narração: cortar início/fim, "cortar silêncio do início e do fim", encurtar pausas longas (pausa máxima), **pausa extra entre frases** (insere silêncio), **velocidade da voz 0,7×–1,3× sem mudar o tom** (implemente WSOLA: janelas Hann de 40 ms, busca de correlação ±12 ms).
- "Sincronizar tocando": o áudio toca e a pessoa toca num botão grande no começo de cada frase (compensar 120 ms de reação).
- Ajuste fino global da legenda (−0,6 a +0,6 s), volume da voz, ritmo sem áudio (palavras/s).
- Música de fundo: enviar, ou **"Gerar trilha"** sintetizada com Web Audio (OfflineAudioContext: progressão Am–F–C–G, pads com dente-de-serra desafinado + passa-baixa, baixo senoidal, arpejo, reverb por convolução com ruído decaindo). Volume e fade no final.
- **Som de estúdio** (ligado por padrão): normalizar a voz pelo RMS só dos trechos com fala (alvo ~0,14, ganho entre 0,5× e 4×), compressor leve na voz, **ducking** (a música abaixa para X% enquanto a voz fala e volta nas pausas, com setTargetAtTime) e limitador no master. Meta: ~−14 LUFS, pico abaixo de 0 dBFS.
- **Efeitos sonoros sintetizados** (sem baixar arquivos, via OfflineAudioContext): boom, impacto de cinema (braam), batida seca, whoosh com panorâmica, subida de suspense (termina no início da cena), reverso, coração batendo, notificação, glitch, pop, clique de câmera. Botões "Sugerir efeitos" (boom na abertura, whoosh nas passagens, um impacto na revelação, suspense antes da chamada, notificação na chamada) e "Tirar todos"; volume dos efeitos; enviar efeito próprio; opção de tremer/piscar a tela nos impactos.

## 8. Sincronização da legenda (o mais importante)

- Separar palavras exatamente como `linha.split(/\s+/)`.
- Detecção de voz: passa-alta de 250 Hz, RMS em quadros de 20 ms, limiar = ruído (percentil 10) + 10% da faixa até o percentil 95; preencher buracos ≤120 ms; remover blips <60 ms.
- Unidades = **frases** (quebra em . ! ? … e em troca de cena). Encontrar pausas ≥160 ms e escolher, por **programação dinâmica global**, qual pausa inicia cada frase (custo = distância da posição esperada pela proporção de letras − bônus por pausa longa; permitir "sem pausa" com custo fixo).
- Dentro de cada frase, distribuir as palavras pelos quadros com voz, proporcional ao nº de letras + 1,5.
- Mostrar cada palavra 80 ms antes de ser falada.
- Se o projeto tiver **tempos exatos por palavra** (ex.: vindos da ElevenLabs `with-timestamps`), usar esses tempos diretamente, desde que batam com a narração atual e as configurações.
- Avisar a pessoa: a legenda precisa ter as mesmas palavras que a voz fala.

## 9. Aba Estilo

- ⭐ **Meu estilo padrão**: salvar o visual atual (estilo da legenda, chamada, setas, efeitos, música, ritmo da voz, estilo de imagem, foto por cima) e aplicar em projetos novos automaticamente; botão "Aplicar o padrão aqui".
- Formato: Reels 9:16 ou Feed 4:5.
- Ícone e setas do WhatsApp: galeria visual com 8 ícones desenhados em canvas (WhatsApp, balão, telefone, conversa, coração, dedo, etc.), 7 tipos de setas, animações cascata/pulsar/pular, quantidade, tamanho, cores, texto em 2 linhas, opção "texto dentro de um botão", altura da chamada, tempo que a tela final segura. As setas nunca podem entrar na área coberta pelo Instagram.
- Foto/logo por cima: na chamada (círculo com borda verde), canto esquerdo, canto direito ou sempre.
- Legenda: modos **Digitando** (letra por letra no ritmo da fala), **Palavra**, **Bloco** (palavra falada destacada) e **Frase** (frase inteira parada, palavra falada destacada); 5 fontes; contorno/tarja preta/simples; tamanho, altura, letras por bloco, altura da imagem; cor do texto e de destaque; maiúsculas.
- **Palavras-chave em destaque**: lista base (traição, verdade, segredo, escondido, sinais, amor, WhatsApp, grátis, agora, hoje, dinheiro, dívidas, medo, sozinha…) + palavras extras do usuário; cor própria que contrasta automaticamente com a cor de destaque, e "pop" de escala 1→1,2→1 em 0,32 s quando aparecem.
- Imagens e transições: 10 movimentos de câmera por cena (zoom in/out, zoom rápido de impacto, deslizar esquerda/direita, subir, câmera na mão, batida de coração, parado, automático), 7 entradas (dissolver, corte seco, flash branco, empurrar, zoom de entrada, passar pelo preto), "Sugerir movimentos e entradas" pelo clima/efeito.
- Cenas sem foto mostram **fundos animados por clima** (triste azul, tenso vermelho, romântico rosa com coração, esperança dourado, mistério roxo, urgente laranja) com brilho, raios de luz e partículas bokeh.

## 10. Exportar

- Renderizar no canvas e gravar com `canvas.captureStream(30)` + áudio da Web Audio via `MediaStreamDestination` + `MediaRecorder` (preferir `video/mp4` H.264/AAC no iPhone; cair para WebM).
- Qualidade: Full HD 1080×1920 (14 Mbps) ou HD 720×1280; 4:5 ajusta a altura.
- Gravação em tempo real com barra de progresso, pedido de tela ligada (Wake Lock), botão cancelar; **se o app sair da tela, interromper e avisar** em vez de entregar vídeo quebrado.
- Prévia do vídeo pronto + "Salvar vídeo" (Web Share API com arquivo; senão download).
- "Salvar capa": JPG 1080 do quadro atual da prévia.
- Checklist antes de exportar: cenas com foto, narração, duração, música.

## 11. Armazenamento

- Projetos: um registro por projeto (JSON) + lista de projetos. Arquivos (fotos, áudios, vídeos) no **IndexedDB guardados como ArrayBuffer** (não como Blob: o Safari do iPhone pode corromper Blobs guardados). Antes de usar um arquivo, conferir se ele abre (imagem decodifica, vídeo carrega metadados).
- Limpeza: apagar do IndexedDB só os arquivos que nenhum projeto e nem a galeria usam, ao abrir o app.
- Opcional (recomendado): sincronizar projetos, galeria, estilo padrão e arquivos com um backend/nuvem do usuário, para não perder nada se o navegador limpar os dados.

## 12. Critérios de aceite

- Funciona no iPhone (Safari e Chrome) em tela de ~390 px, sem rolagem horizontal.
- Criar projeto → aplicar roteiro pronto → enviar narração → completar fotos → efeitos automáticos → exportar MP4 Full HD, tudo sem erro no console.
- Legenda alinhada à voz: 90% das palavras com erro ≤0,5 s numa narração real com música de fundo.
- Fechar e reabrir o app mantém projetos, fotos, áudio e estilo.
- Textos da interface em português do Brasil, simples e diretos.

Comece me mostrando a estrutura de dados e a lista de funções, depois entregue o arquivo HTML completo.
