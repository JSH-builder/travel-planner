"""참고 영상 분석: 장면 길이(컷 간격) · 말소리 비율 · 소리 크기 · 장면 모음 이미지.
  C:\\tn-video\\venv\\Scripts\\python.exe C:\\tn-video\\analyze_ref.py C:\\tn-video\\ref\\nl.mp4
"""
import json, os, re, statistics, subprocess, sys, tempfile
from pathlib import Path

os.environ.setdefault("TORCH_HOME", r"C:\tn-video\cache\torch")
src = Path(sys.argv[1])
out = src.with_suffix("")
out.mkdir(exist_ok=True)


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")


# 1) 장면 바뀜 (ffmpeg scene 점수 0.3 이상)
r = run(["ffmpeg", "-hide_banner", "-i", str(src), "-vf", "select='gt(scene,0.3)',showinfo", "-an", "-f", "null", "-"])
cuts = [float(m) for m in re.findall(r"pts_time:([\d.]+)", r.stderr)]
dur = float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(src)]).stdout.strip())
shots = [b - a for a, b in zip([0.0] + cuts, cuts + [dur]) if b - a > 0.2]

# 2) 말소리 비율 (Silero VAD) · 소리 크기
wav = Path(tempfile.gettempdir()) / f"{src.stem}_16k.wav"
run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", "16000", str(wav)])
import wave
import numpy as np
import torch
from silero_vad import get_speech_timestamps, load_silero_vad
model = load_silero_vad()
with wave.open(str(wav)) as w:  # torchaudio 대신 표준 wave로 읽기 (torchcodec 없이)
    audio = torch.from_numpy(np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768)
speech = get_speech_timestamps(audio, model, sampling_rate=16000, return_seconds=True)
speech_s = sum(s["end"] - s["start"] for s in speech)
loud = run(["ffmpeg", "-hide_banner", "-i", str(src), "-af", "ebur128", "-f", "null", "-"]).stderr
lufs = re.findall(r"I:\s+(-?[\d.]+) LUFS", loud)

# 3) 장면 모음 이미지 (컷마다 한 장, 최대 24장 → 6x4)
for k, t in enumerate(([0.5] + cuts)[:24]):
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{t + 0.4:.2f}", "-i", str(src), "-frames:v", "1", "-vf", "scale=320:-2", str(out / f"s{k:02d}.jpg")])
run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-framerate", "1", "-i", str(out / "s%02d.jpg"), "-vf", "tile=6x4:padding=4:color=white", "-frames:v", "1", str(out / "sheet.jpg")])

res = {
    "file": src.name, "seconds": round(dur, 1), "cuts": len(cuts),
    "shot_avg": round(statistics.mean(shots), 2), "shot_median": round(statistics.median(shots), 2),
    "shot_p10_p90": [round(sorted(shots)[int(len(shots) * 0.1)], 2), round(sorted(shots)[int(len(shots) * 0.9)], 2)],
    "speech_ratio": round(speech_s / dur, 3), "speech_segments": len(speech), "loudness_LUFS": lufs[-1] if lufs else None,
}
print(json.dumps(res, ensure_ascii=False))
(out / "stats.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
