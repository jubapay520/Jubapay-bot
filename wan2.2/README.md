# Wan 2.2 — geração de vídeo por IA

Scripts para instalar e usar o [Wan 2.2](https://github.com/Wan-Video/Wan2.2) (modelo open-source da Alibaba).

## Requisitos
- Linux com GPU NVIDIA (CUDA 12.x)
- **TI2V-5B** (recomendado): ~24 GB de VRAM (ex.: RTX 4090) e ~40 GB de disco
- **T2V/I2V-A14B**: ~80 GB de VRAM (ex.: A100/H100)

> O GitHub só guarda o código; o Wan 2.2 precisa **rodar** numa máquina com GPU
> (seu PC, RunPod, Vast.ai, Google Colab Pro com A100, etc.).

## Instalação
```bash
git clone https://github.com/jubapay520/Jubapay-bot.git
cd Jubapay-bot/wan2.2
bash install.sh            # baixa o modelo ti2v-5B
# ou: bash install.sh t2v-A14B
```

## Gerar vídeo
```bash
bash gerar.sh "Um gato surfando numa praia ao pôr do sol"
bash gerar.sh "O gato começa a dançar" foto.jpg   # imagem -> vídeo
```
O vídeo `.mp4` é salvo dentro da pasta `Wan2.2/`.
