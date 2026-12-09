# VSL pronta pelo chat

O app tem o botão **"Pedir VSL pronta ao Claude"**. Ele grava um pedido na nuvem do usuário:
`data/users/<id>/vsl/pedidos/<pedidoId>` com `projectId, projectName, script, voice (f|m), tone (emo|neutro),
img (ia|galeria), chars, imgStyle, status: "pendente", created`.

Quando o usuário diz **"faz meus pedidos"**, o Claude, para cada pedido pendente:

1. **Voz** – grava `script` (uma cena por linha) e roda
   `vsl_pronta.py roteiro.txt <voice> saida/ <tone>`. Vozes: f+emo Marianne, f+neutro Viviane,
   m+emo Cajó, m+neutro Mateus. Sai `narracao.mp3`, `narracao.b64.txt` e `word_times.json`.
2. **Imagens (img = ia)** – para cada cena, cria o nó com `creative_generate_image` (estimate_only, modelo
   `gpt-image-2.5-sunburst`), muda `aspect_ratio` para `9:16` com `creative_update_node`, roda com
   `creative_run_flow_nodes` (1 variação), espera e baixa o `master_url` (link assinado completo; o host
   `elevenlabsusercontent.com` precisa estar liberado). Prompt: estilo + frase da cena + personagens + "sem texto".
   ~190 créditos por imagem.
3. **Envio** – sobe `narracao.b64.txt` (texto) e cada imagem (PNG/JPEG) como arquivos do app; acrescenta em
   `vslfiles.map[<fileId>]` `{a: <assetId>, t, n, w}` (w = true só para o áudio em base64) e as imagens na
   galeria (`vsllib.items`, etiqueta com o clima e palavras da cena).
   A narração também vai para o banco, em pedaços de 200.000 caracteres de base64, em
   `vsl/blobs/<fileId>_<n>` com `{b: "..."}`, e a entrada do mapa ganha `db: <nº de pedaços>`. O app lê
   esse caminho primeiro: no iPhone o download do arquivo pode ser recusado, e a leitura do banco funciona.
   O banco tem limite de 100 MB; cada narração de ~30 s ocupa ~0,55 MB.
4. **Projeto novo** – grava `vsl/projects/<novoId>` com nome `"<projeto> · Pronta"`, `st` com o roteiro,
   `files.narr`, `files.scenes` (uma imagem por cena, ou vazio se img = galeria), `wordTimes`
   (`sig = "<fileId>|0|0|false|0.4|1|0|<nº de cenas>"`), áudio sem ajustes, e o estilo padrão do usuário
   (`vslstyle`) se existir. Não altera o projeto original.
5. **Status** – atualiza o pedido para `status: "pronto"` (ou `"erro"` com `note`).
