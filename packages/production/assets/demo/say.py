# say.py: one sentence, several local Kokoro voices, no internet. WR runs it as a REAL demo (A6 V2) and replays its
# printed lines on screen, so every line is short and viewer-friendly.
#   python say.py "<sentence>" af_heart am_michael bf_emma
# Writes <voice>.wav (24 kHz mono) into the current directory.
import os
import sys
import time
import warnings

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
warnings.filterwarnings("ignore")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

text = sys.argv[1]
voices = sys.argv[2:]
t0 = time.time()
import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
from kokoro import KModel, KPipeline  # noqa: E402

model = KModel(repo_id="hexgrad/Kokoro-82M").eval()
print(f"Kokoro-82M loaded from disk in {time.time() - t0:.1f}s", flush=True)
pipes = {}
for voice in voices:
    t1 = time.time()
    code = voice[:1] if voice[:1] in ("a", "b") else "a"
    if code not in pipes:
        pipes[code] = KPipeline(lang_code=code, repo_id="hexgrad/Kokoro-82M", model=model)
    parts = [np.asarray(r.audio.tolist(), dtype=np.float32) for r in pipes[code](text, voice=voice) if r.audio is not None]
    audio = np.concatenate(parts)
    sf.write(f"{voice}.wav", audio, 24000)
    print(f"{voice}.wav  {len(audio) / 24000:.1f}s of speech in {time.time() - t1:.1f}s", flush=True)
print(f"done: {len(voices)} files in {time.time() - t0:.1f}s", flush=True)
