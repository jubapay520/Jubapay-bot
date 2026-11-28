# VSL pronta pelo chat

Fluxo que o Claude usa para entregar uma VSL já narrada dentro do Estúdio VSL:

1. `vsl_pronta.py roteiro.txt VOICE_ID saida/` gera a narração na ElevenLabs com o tempo de cada palavra.
2. `saida/narracao.b64.txt` é enviado como arquivo do app (áudio fica guardado como texto base64).
3. No banco do app, na área privada do usuário (`data/users/<id>`):
   - `vslfiles.map[<fileId>] = {a: <assetId>, t: "audio/mpeg", n: "...mp3", w: true}`
   - `vsl/projects/<projectId>` com `st` contendo o roteiro, `files.narr = <fileId>` e
     `wordTimes = {sig: "<fileId>|0|0|false|0.4|1|0|<nº de cenas>", t: [[início, fim], ...]}`.
4. Ao abrir o app, o projeto aparece na tela inicial com a legenda nos tempos exatos da voz.
