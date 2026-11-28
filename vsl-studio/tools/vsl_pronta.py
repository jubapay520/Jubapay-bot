#!/usr/bin/env python3
"""Generate an ElevenLabs narration with per-word timing for an Estúdio VSL project.

Usage: vsl_pronta.py SCRIPT_TXT VOICE_ID OUT_DIR [MODEL_ID]

SCRIPT_TXT has one scene per line, exactly as the app's Roteiro tab. Writes to OUT_DIR:
  narracao.mp3        the narration
  narracao.b64.txt    the same audio as base64 text (the app's cloud stores audio this way)
  word_times.json     [[start, end], ...] for every word, split the way the app splits words
The API key comes from ELEVENLABS_API_KEY (any value works where a proxy injects the real key).
"""
import base64, json, os, re, sys, urllib.request

def main():
    script_path, voice_id, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    model = sys.argv[4] if len(sys.argv) > 4 else 'eleven_multilingual_v2'
    lines = [l.strip() for l in open(script_path, encoding='utf-8').read().split('\n') if l.strip()]
    text = '\n'.join(lines)
    body = json.dumps({'text': text, 'model_id': model,
                       'voice_settings': {'stability': 0.45, 'similarity_boost': 0.8, 'style': 0.3, 'use_speaker_boost': True}}).encode()
    req = urllib.request.Request(
        f'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_128',
        data=body, headers={'xi-api-key': os.environ.get('ELEVENLABS_API_KEY', 'dummy'), 'Content-Type': 'application/json'})
    res = json.load(urllib.request.urlopen(req, timeout=180))
    al = res.get('alignment') or res['normalized_alignment']
    chars, st, en = al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']
    if ''.join(chars) != text:
        sys.exit('alignment does not match the input text; cannot map word times')
    times, off = [], 0
    for line in lines:
        for m in re.finditer(r'\S+', line):
            a, b = off + m.start(), off + m.end() - 1
            times.append([round(st[a], 3), round(en[b], 3)])
        off += len(line) + 1
    os.makedirs(out_dir, exist_ok=True)
    audio = base64.b64decode(res['audio_base64'])
    open(os.path.join(out_dir, 'narracao.mp3'), 'wb').write(audio)
    open(os.path.join(out_dir, 'narracao.b64.txt'), 'w').write(base64.b64encode(audio).decode())
    json.dump(times, open(os.path.join(out_dir, 'word_times.json'), 'w'))
    print(json.dumps({'words': len(times), 'scenes': len(lines), 'duration': times[-1][1] if times else 0, 'bytes': len(audio)}))

if __name__ == '__main__':
    main()
