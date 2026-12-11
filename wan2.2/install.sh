#!/usr/bin/env bash
# Instala o Wan 2.2 (geração de vídeo por IA) numa máquina Linux com GPU NVIDIA.
# Uso: bash install.sh [modelo]
#   modelo: ti2v-5B (padrão, ~24 GB de VRAM) | t2v-A14B | i2v-A14B (~80 GB de VRAM)
set -euo pipefail

MODELO="${1:-ti2v-5B}"
case "$MODELO" in
  ti2v-5B)  REPO_HF="Wan-AI/Wan2.2-TI2V-5B" ;;
  t2v-A14B) REPO_HF="Wan-AI/Wan2.2-T2V-A14B" ;;
  i2v-A14B) REPO_HF="Wan-AI/Wan2.2-I2V-A14B" ;;
  *) echo "Modelo desconhecido: $MODELO (use ti2v-5B, t2v-A14B ou i2v-A14B)"; exit 1 ;;
esac

command -v nvidia-smi >/dev/null || { echo "ERRO: nenhuma GPU NVIDIA encontrada. O Wan 2.2 precisa de GPU."; exit 1; }

# 1. Código oficial
[ -d Wan2.2 ] || git clone https://github.com/Wan-Video/Wan2.2.git
cd Wan2.2

# 2. Ambiente Python
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install "torch>=2.4.0" torchvision --index-url https://download.pytorch.org/whl/cu124
pip install -r requirements.txt || {
  echo "Falha no requirements (geralmente flash_attn). Instalando sem flash_attn..."
  grep -v flash_attn requirements.txt > /tmp/req_sem_flash.txt
  pip install -r /tmp/req_sem_flash.txt
}

# 3. Pesos do modelo (dezenas de GB)
pip install "huggingface_hub[cli]"
huggingface-cli download "$REPO_HF" --local-dir "./Wan2.2-${MODELO}"

echo
echo "Pronto! Para gerar um vídeo: bash ../gerar.sh \"seu prompt aqui\""
