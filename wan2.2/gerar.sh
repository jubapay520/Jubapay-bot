#!/usr/bin/env bash
# Gera um vídeo com o Wan 2.2 TI2V-5B (texto -> vídeo, 720p).
# Uso: bash gerar.sh "prompt" [imagem.jpg]
set -euo pipefail
cd "$(dirname "$0")/Wan2.2"
source .venv/bin/activate
PROMPT="${1:?Informe o prompt entre aspas}"
EXTRA=()
[ -n "${2:-}" ] && EXTRA=(--image "$2")
python generate.py --task ti2v-5B --size 1280*704 --ckpt_dir ./Wan2.2-ti2v-5B \
  --offload_model True --convert_model_dtype --t5_cpu "${EXTRA[@]}" --prompt "$PROMPT"
