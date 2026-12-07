"""리듬 게임 박자표 만들기: 노래 → 가장 신나는 약 100초 구간(clip.mp3) + 난이도별 노트 시각(chart.json)

  C:\\tn-video\\venv\\Scripts\\python.exe tools/game/make_chart.py <노래> <출력폴더>

- 쉬움: 2박마다(아주 느린 곡은 매 박) · 보통: 매 박 · 어려움: 매 박 + 소리가 강한 반 박(8분음표)
- 박 간격이 들쭉날쭉하면 unstable=true (앱에 '박자 불안정' 표시)
"""

import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

LEAD = 2.0      # 첫 노트 전 여유 (초)
LENGTH = 100.0  # 게임 구간 길이 (초)


def load(song: Path, tmp: Path):
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(song), "-ac", "1", "-ar", "22050", str(tmp)], check=True)
    with wave.open(str(tmp)) as w:
        y = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        sr = w.getframerate()
    tmp.unlink(missing_ok=True)
    return y, sr


def main(song: Path, out: Path):
    import librosa
    out.mkdir(parents=True, exist_ok=True)
    y, sr = load(song, out / "_a.wav")
    total = len(y) / sr
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
    beats = np.asarray(beats, dtype=float)
    if len(beats) < 32:
        raise SystemExit("박자를 찾지 못했어요")
    diffs = np.diff(beats)
    period = float(np.median(diffs))
    unstable = bool(np.std(diffs) / period > 0.08)

    # 가장 신나는 구간 (4박 단위로 옮겨 가며 소리 에너지 평균이 가장 큰 곳)
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=512)[0]
    t_rms = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=512)
    length = min(LENGTH, total - 1.0)
    best, start = -1.0, beats[0]
    for b in beats[::4]:
        if b + length > total:
            break
        e = float(rms[(t_rms >= b) & (t_rms < b + length)].mean())
        if e > best:
            best, start = e, b
    end = start + length
    c0 = max(0.0, start - LEAD)  # 구간 파일의 0초 = 노래의 c0초

    # 반 박 위치의 소리 세기 (어려움 난이도용)
    env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=512)
    t_env = librosa.frames_to_time(np.arange(len(env)), sr=sr, hop_length=512)

    def strength(t):
        sel = env[(t_env >= t - 0.04) & (t_env <= t + 0.04)]
        return float(sel.max()) if len(sel) else 0.0

    inwin = beats[(beats >= max(start, c0 + LEAD)) & (beats < end - 0.3)]  # 첫 노트 전 최소 2초
    on_beat = [strength(t) for t in inwin]
    cut = float(np.percentile(on_beat, 60)) if on_beat else 1.0
    halves = [(a + b) / 2 for a, b in zip(inwin, inwin[1:]) if strength((a + b) / 2) >= cut]

    step = 2 if period < 0.75 else 1  # 80BPM보다 빠르면 쉬움은 2박마다
    rel = lambda ts: [round(float(t) - c0, 3) for t in ts]  # noqa: E731
    hard = sorted(list(inwin) + halves)
    hard = [t for k, t in enumerate(hard) if k == 0 or t - hard[k - 1] >= 0.16]
    chart = {
        "bpm": round(60 / period),
        "dur": round(end - c0 + 1.0, 2),
        "unstable": unstable,
        "notes": {"easy": rel(inwin[::step]), "normal": rel(inwin), "hard": rel(hard)},
    }
    fade_out = max(0.0, end - c0 - 1.5)
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{c0:.3f}", "-t", f"{end - c0 + 1.0:.3f}", "-i", str(song),
                    "-af", f"afade=t=in:d={min(LEAD, 1.0)},afade=t=out:st={fade_out:.2f}:d=2", "-ac", "2", "-ar", "44100", "-b:a", "128k",
                    str(out / "clip.mp3")], check=True)
    (out / "chart.json").write_text(json.dumps(chart), encoding="utf-8")
    print(json.dumps({"bpm": chart["bpm"], "notes": {k: len(v) for k, v in chart["notes"].items()}, "unstable": unstable}))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
