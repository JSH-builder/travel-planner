"""희희락락 추억 영상 만들기 (video/STYLE_GUIDE.md 기준). 노트북에서만 실행 — 사진·영상을 밖으로 보내지 않는다.

  C:\\tn-video\\venv\\Scripts\\python.exe make_video.py plan.json out.mp4

plan.json (작업기가 만듦):
  {kind: "date"|"trip", title, place, us: {a, b}, start, end, rating, notes: {이름: 한마디},
   items: [{id, name, area, day, time, review, rating}],
   media: [{file, kind: photo|video, day, item, taken}]}   # file = 내려받은 원본 경로 (영문 경로)

흐름: 사진·영상 점수 매기기(선명도·밝기·흔들림·비슷한 사진 빼기) → 장소별로 고르기 → 인트로(하이라이트) →
      장소마다 📍자막 + 감상 한 줄 → 엔딩(오늘의 한 장 · 하트 · 함께 간 곳) → 잔잔한 음악(직접 합성) → 음량 맞추기
진행 상황은 'PROGRESS 텍스트' 줄로 출력 (작업기가 앱에 보여 줌)
"""
import json, math, random, shutil, subprocess, sys, wave
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

FPS = 30
SHOT = 3.0            # 장면 하나 (가이드: 평균 약 3초)
INTRO_SHOT = 1.6      # 인트로 몽타주 컷
FONTS = Path(r"C:\Windows\Fonts")
SANS, SANS_B, SERIF, EMOJI = FONTS / "malgun.ttf", FONTS / "malgunbd.ttf", FONTS / "batang.ttc", FONTS / "seguiemj.ttf"
ACCENT = (255, 77, 46)
WEEK = "월화수목금토일"


def say(msg):
    print(f"PROGRESS {msg}", flush=True)


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise RuntimeError(f"{Path(cmd[0]).name} 실패: {r.stderr[-600:]}")
    return r


def font(path, size):
    try:
        return ImageFont.truetype(str(path), size)
    except OSError:
        return ImageFont.load_default()


# ---------------------------------------------------------------- 점수 매기기
def dhash(gray):
    small = cv2.resize(gray, (9, 8), interpolation=cv2.INTER_AREA)
    return (small[:, 1:] > small[:, :-1]).flatten()


def score_photo(path):
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    img.thumbnail((640, 640))
    g = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
    sharp = cv2.Laplacian(g, cv2.CV_64F).var()
    bright = g.mean() / 255
    expo = 1 - min(1, abs(bright - 0.52) / 0.42)          # 너무 어둡거나 하얗게 날아가면 감점
    s = min(1, math.log1p(sharp) / 7.0) * 0.65 + expo * 0.35
    return s, dhash(g), img.width >= img.height


def score_video(path):
    """가장 흔들림 적고 선명한 3초 구간 찾기 (0.25초 간격으로 훑음)"""
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    dur = n / fps if n else 0
    step = max(1, int(fps / 4))
    sharp, shake, prev, frames, k = [], [], None, None, 0
    w = h = 0
    while True:
        ok = cap.grab()
        if not ok:
            break
        if k % step == 0:
            ok, f = cap.retrieve()
            if not ok:
                break
            h, w = f.shape[:2]
            g = cv2.cvtColor(cv2.resize(f, (160, int(160 * h / max(1, w)))), cv2.COLOR_BGR2GRAY).astype(np.float32)
            sharp.append(cv2.Laplacian(g, cv2.CV_64F).var())
            if prev is not None:
                (dx, dy), _ = cv2.phaseCorrelate(prev, g)
                shake.append(min(20.0, math.hypot(dx, dy)))
            else:
                shake.append(0.0)
            prev = g
        k += 1
    cap.release()
    if dur < 1.2 or not sharp:
        return None
    win = max(1, int(SHOT * 4))
    best, start = -1e9, 0.0
    for i in range(0, max(1, len(sharp) - win + 1)):
        s = np.mean(np.log1p(sharp[i:i + win])) / 7 - np.mean(shake[i:i + win]) / 6
        if s > best:
            best, start = s, i / 4
    length = min(SHOT, dur - start)
    return {"score": float(max(0.0, min(1.0, best + 0.3))), "start": start, "len": length, "landscape": w >= h, "dur": dur}


# ---------------------------------------------------------------- 글자 그림 (투명 PNG)
def text_size(d, text, f):
    b = d.textbbox((0, 0), text, font=f)
    return b[2] - b[0], b[3] - b[1]


def overlay_png(W, H, out, *, place=None, area=None, feel=None, chapter=None, title=None, sub=None):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    u = min(W, H) / 1080
    # 오른쪽 위 작은 '희희락락'
    f = font(SANS, int(26 * u))
    tw, _ = text_size(d, "희희락락", f)
    d.text((W - tw - int(36 * u), int(30 * u)), "희희락락", font=f, fill=(255, 255, 255, 180))
    if title:  # 인트로 제목 (세리프, 자간 넓게)
        fs = font(SERIF, int(30 * u))
        # 자간 넓게, 화면 폭 86% 안에 들어올 때까지 줄이기
        for size in range(int(78 * u), int(30 * u), -4):
            ft = font(SERIF, size)
            spaced = " ".join(title) if len(title) <= 16 else title
            tw, th = text_size(d, spaced, ft)
            if tw <= W * 0.86:
                break
        y = int(H * 0.66)
        if sub:
            sw, _ = text_size(d, sub, fs)
            d.text(((W - sw) / 2 + 2, y - int(50 * u) + 2), sub, font=fs, fill=(0, 0, 0, 90))
            d.text(((W - sw) / 2, y - int(50 * u)), sub, font=fs, fill=(255, 255, 255, 235))
        d.text(((W - tw) / 2 + 3, y + 3), spaced, font=ft, fill=(0, 0, 0, 110))
        d.text(((W - tw) / 2, y), spaced, font=ft, fill=(255, 255, 255, 255))
    if chapter:  # Day 1 · 12/6 (토)
        fc = font(SERIF, int(44 * u))
        d.text((int(56 * u) + 2, int(70 * u) + 2), chapter, font=fc, fill=(0, 0, 0, 110))
        d.text((int(56 * u), int(70 * u)), chapter, font=fc, fill=(255, 255, 255, 250))
    if place:  # 📍 장소
        fp, fa, fe = font(SANS_B, int(40 * u)), font(SANS, int(26 * u)), font(EMOJI, int(36 * u))
        x, y = int(56 * u), int(H - 170 * u)
        try:
            d.text((x, y + int(4 * u)), "📍", font=fe, embedded_color=True)
        except Exception:
            d.text((x, y), "•", font=fp, fill=(255, 255, 255, 255))
        x2 = x + int(48 * u)
        d.text((x2 + 2, y + 2), place, font=fp, fill=(0, 0, 0, 120))
        d.text((x2, y), place, font=fp, fill=(255, 255, 255, 255))
        if area:
            d.text((x2, y + int(54 * u)), area, font=fa, fill=(255, 255, 255, 215))
    if feel:  # 감상 한 줄: 반투명 주홍 상자 + 흰 글씨 (가운데 아래)
        ff = font(SANS_B, int(34 * u))
        lines, cur = [], ""
        for ch in feel:
            if text_size(d, cur + ch, ff)[0] > W * 0.78:
                lines.append(cur)
                cur = ch
            else:
                cur += ch
        lines = (lines + [cur])[:2]
        lh = int(48 * u)
        y = int(H - 120 * u - lh * len(lines))
        for ln in lines:
            tw, _ = text_size(d, ln, ff)
            pad = int(16 * u)
            d.rounded_rectangle(((W - tw) / 2 - pad, y - int(6 * u), (W + tw) / 2 + pad, y + lh - int(4 * u)), radius=int(10 * u),
                                fill=ACCENT + (190,))
            d.text(((W - tw) / 2, y), ln, font=ff, fill=(255, 255, 255, 255))
            y += lh + int(6 * u)
    im.save(out)


# ---------------------------------------------------------------- 장면 만들기
def prep_photo(src, W, H, out, scale=1.12):
    """세로/가로가 화면과 다르면 흐린 배경 위에 가운데. 살짝 크게 만들어 느린 확대용 여유"""
    img = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    CW, CH = int(W * scale), int(H * scale)
    bg = ImageOps.fit(img, (CW, CH), Image.LANCZOS)
    if abs(img.width / img.height - W / H) > 0.25:
        bg = bg.filter(ImageFilter.GaussianBlur(40)).point(lambda v: int(v * 0.72))
        fg = ImageOps.contain(img, (CW, CH), Image.LANCZOS)
        bg.paste(fg, ((CW - fg.width) // 2, (CH - fg.height) // 2))
    bg.save(out, quality=92)


def seg_photo(img, ovl, dur, W, H, out, zoom_in=True):
    frames = int(dur * FPS)
    z = f"1+0.045*on/{frames}" if zoom_in else f"1.045-0.045*on/{frames}"
    vf = (f"[0:v]zoompan=z='{z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps={FPS},"
          f"crop={W}:{H},format=yuv420p[v];[v][1:v]overlay=0:0,format=yuv420p[o]")
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(img), "-i", str(ovl),
         "-f", "lavfi", "-t", f"{dur}", "-i", "anullsrc=r=48000:cl=stereo",
         "-filter_complex", vf, "-map", "[o]", "-map", "2:a", "-t", f"{dur:.3f}", "-r", str(FPS),
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", str(out)])


def has_audio(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    return bool(r.stdout.strip())


def seg_video(src, start, dur, ovl, W, H, out, pad_to=None):
    fit = (f"[0:v]split[a][b];[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=24:2,eq=brightness=-0.08[bg];"
           f"[b]scale={W}:{H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,fps={FPS},setsar=1,format=yuv420p"
           + (f",tpad=stop_mode=clone:stop_duration={pad_to - dur:.3f}" if pad_to and pad_to > dur + 0.01 else "") + "[v];"
           f"[v][1:v]overlay=0:0,format=yuv420p[o]")
    audio = has_audio(src)
    total = pad_to if pad_to and pad_to > dur else dur
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{start:.2f}", "-t", f"{dur:.2f}", "-i", str(src), "-i", str(ovl)]
    if not audio:
        cmd += ["-f", "lavfi", "-t", f"{total}", "-i", "anullsrc=r=48000:cl=stereo"]
    cmd += ["-filter_complex", fit + (";[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.9,afade=t=in:d=0.15,afade=t=out:st="
                                      f"{max(0, dur - 0.25):.2f}:d=0.25,apad=whole_dur={total:.3f}[aa]" if audio else ""),
            "-map", "[o]", "-map", "[aa]" if audio else "2:a", "-t", f"{total:.3f}", "-r", str(FPS),
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", str(out)]
    run(cmd)


def ending_image(cover, W, H, out, title, date_line, rating, places, names, credit=""):
    """오늘의 한 장 + 하트 + 함께 간 곳"""
    base = ImageOps.exif_transpose(Image.open(cover)).convert("RGB") if cover else Image.new("RGB", (W, H), (40, 30, 30))
    CW, CH = int(W * 1.06), int(H * 1.06)
    bg = ImageOps.fit(base, (CW, CH)).filter(ImageFilter.GaussianBlur(36)).point(lambda v: int(v * 0.55))
    d = ImageDraw.Draw(bg)
    u = min(W, H) / 1080
    portrait = H > W
    pw = int((W * (0.62 if portrait else 0.34)))
    photo = ImageOps.fit(base, (pw, int(pw * 1.25)))
    frame = Image.new("RGBA", (photo.width + int(24 * u), photo.height + int(90 * u)), (250, 248, 244, 255))
    frame.paste(photo, (int(12 * u), int(12 * u)))
    frame = frame.rotate(-3, expand=True, resample=Image.BICUBIC, fillcolor=(0, 0, 0, 0))  # 살짝 기운 폴라로이드
    fx = (CW - frame.width) // 2 if portrait else int(CW * 0.1)
    fy = int(CH * 0.1) if portrait else (CH - frame.height) // 2
    bg.paste(frame, (fx, fy), frame)
    tx = int(CW * 0.12) if portrait else int(CW * 0.52)
    ty = fy + frame.height + int(50 * u) if portrait else int(CH * 0.3)
    ft, fd, fl, fh = font(SERIF, int(58 * u)), font(SANS, int(28 * u)), font(SANS, int(30 * u)), font(EMOJI, int(40 * u))
    d.text((tx, ty), title, font=ft, fill=(255, 255, 255))
    ty += int(80 * u)
    d.text((tx, ty), date_line, font=fd, fill=(255, 255, 255, 220))
    ty += int(54 * u)
    if rating:
        hx = tx
        for k in range(5):
            try:
                d.text((hx, ty), "❤" if k < rating else "🤍", font=fh, embedded_color=True)
            except Exception:
                pass
            hx += int(52 * u)
        ty += int(70 * u)
    if places:
        d.text((tx, ty), "함께 간 곳", font=fd, fill=(255, 210, 200))
        ty += int(44 * u)
        for p in places[:6]:
            d.text((tx, ty), f"· {p}", font=fl, fill=(255, 255, 255))
            ty += int(44 * u)
    if names:
        d.text((tx, ty + int(20 * u)), names, font=fd, fill=(255, 255, 255, 200))
    if credit:  # 무료 음악(CC BY) 출처 표시
        fc = font(SANS, int(20 * u))
        cw = d.textlength(credit, font=fc)
        while cw > W * 0.9 and getattr(fc, "size", 0) > 10:
            fc = font(SANS, fc.size - 1)
            cw = d.textlength(credit, font=fc)
        d.text(((CW - cw) / 2, CH - (CH - H) / 2 - int(44 * u)), credit, font=fc, fill=(255, 255, 255, 170))
    bg.save(out, quality=92)


# ---------------------------------------------------------------- 음악 (직접 합성: 저작권 걱정 없음)
def make_music(seconds, out, seed=7):
    """잔잔한 피아노풍 아르페지오 + 패드 (C–Am–F–G, 72bpm)"""
    sr = 48000
    rng = random.Random(seed)
    n = int(seconds * sr) + sr
    mix = np.zeros(n, dtype=np.float32)
    chords = [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]]
    beat = 60 / 72
    t_note = np.arange(int(sr * 2.6)) / sr

    def tone(midi, amp, length=2.6):
        f = 440 * 2 ** ((midi - 69) / 12)
        t = t_note[: int(sr * length)]
        env = np.exp(-t * 2.2) * (1 - np.exp(-t * 60))
        w = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
        return (w * env * amp).astype(np.float32)

    pos, bar = 0.0, 0
    while pos < seconds:
        ch = chords[bar % 4]
        # 패드 (길게, 작게)
        start = int(pos * sr)
        pad_len = int(beat * 4 * sr)
        tp = np.arange(pad_len) / sr
        pad = sum(np.sin(2 * np.pi * 440 * 2 ** ((m - 12 - 69) / 12) * tp) for m in ch[:3]) * 0.035
        pad *= np.minimum(1, tp / 0.8) * np.minimum(1, (pad_len / sr - tp) / 0.8)
        mix[start:start + pad_len] += pad[: max(0, min(pad_len, n - start))]
        # 아르페지오 (8분음표)
        pattern = [0, 2, 1, 3, 2, 1, 3, 2]
        for k, idx in enumerate(pattern):
            s = int((pos + k * beat / 2) * sr)
            if s >= n:
                break
            note = tone(ch[idx] + (12 if rng.random() < 0.12 else 0), 0.11 * (1.0 if k % 2 == 0 else 0.75))
            e = min(n, s + len(note))
            mix[s:e] += note[: e - s]
        pos += beat * 4
        bar += 1
    # 간단한 잔향
    ir = (np.random.default_rng(seed).standard_normal(int(sr * 1.2)) * np.exp(-np.arange(int(sr * 1.2)) / sr * 4)).astype(np.float32) * 0.015
    wet = _fft_conv(mix, ir)
    out_sig = mix * 0.8 + wet * 0.6
    out_sig = out_sig[: int(seconds * sr)]
    fade = int(3 * sr)
    out_sig[-fade:] *= np.linspace(1, 0, fade)
    out_sig[: int(sr)] *= np.linspace(0, 1, int(sr))
    out_sig /= max(1e-6, np.abs(out_sig).max()) / 0.6
    stereo = np.stack([out_sig, np.roll(out_sig, 240)], axis=1)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((stereo * 32767).astype(np.int16).tobytes())


def _fft_conv(a, b):
    n = len(a) + len(b) - 1
    size = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(a, size) * np.fft.rfft(b, size), size)[: len(a)].astype(np.float32)


# ---------------------------------------------------------------- 노래 박자
def beat_timeline(song, plan_segs):
    """노래 박자에 맞춰 장면 길이 정하기.
    - 한 장면 = 약 3초가 되는 짝수 박 (예: 92BPM → 4박 ≈ 2.6초), 인트로는 그 절반, 엔딩은 두 배
    - 노래에서 가장 신나는(소리 에너지가 큰) 구간을 마디(4박) 단위로 골라 그 박자에서 시작
    - 노래가 모자라면 본문 장면을 줄임
    돌려주는 것: (장면별 길이, 노래 시작 초, 장면 목록)"""
    import librosa
    tmp = Path(song).with_name("_beat.wav")
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(song), "-ac", "1", "-ar", "22050", str(tmp)])
    with wave.open(str(tmp)) as w:
        y = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        sr = w.getframerate()
    tmp.unlink(missing_ok=True)
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
    beats = np.asarray(beats, dtype=float)
    if len(beats) < 16:
        raise RuntimeError("노래 박자를 찾지 못했어요")
    beat = float(np.median(np.diff(beats)))
    per = max(2, 2 * round(3.0 / beat / 2))            # 본문 한 장면 박 수
    want = {"intro": max(1, per // 2), "intro_last": per, "body": per, "end": per * 2}
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=512)[0]
    t_rms = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=512)

    def energy(a, b):
        sel = rms[(t_rms >= a) & (t_rms < b)]
        return float(sel.mean()) if len(sel) else 0.0

    segs = list(plan_segs)
    while True:
        need = sum(want[k] for _, k, _ in segs)
        if need <= len(beats) - 1 or sum(1 for _, k, _ in segs if k == "body") <= 3:
            break
        i = max(i for i, (_, k, _) in enumerate(segs) if k == "body")  # 노래가 짧으면 본문 뒤쪽부터 빼기
        segs.pop(i)
    need = min(need, len(beats) - 1)
    best, start = -1.0, 0
    for b0 in range(0, len(beats) - need, 4):        # 마디 단위
        e = energy(beats[b0], beats[b0 + need])
        if e > best:
            best, start = e, b0
    t0 = beats[start]
    marks, idx = [0.0], start
    for _, k, _ in segs:
        idx = min(idx + want[k], len(beats) - 1)
        marks.append(round((beats[idx] - t0) * FPS) / FPS)   # 프레임에 맞춰 반올림 (밀림 없음)
    durs = [max(0.4, b - a) for a, b in zip(marks, marks[1:])]
    say(f"노래 박자 {float(np.atleast_1d(tempo)[0]):.0f}BPM · 장면당 {per}박 · {t0:.0f}초 부분부터")
    return durs, float(t0), segs


# ---------------------------------------------------------------- 구성
def label_day(day):
    d = datetime.strptime(day, "%Y-%m-%d")
    return f"{d.month}/{d.day} ({WEEK[d.weekday()]})"


def main(plan_path, out_path):
    plan = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    work = Path(plan_path).parent / "build"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    kind = plan.get("kind", "date")
    items = {i["id"]: i for i in plan.get("items", [])}

    say("사진·영상 살펴보는 중")
    media = []
    for k, m in enumerate(plan["media"]):
        try:
            if m["kind"] == "photo":
                s, h, land = score_photo(m["file"])
                media.append({**m, "score": s, "hash": h, "landscape": land})
            else:
                v = score_video(m["file"])
                if v:
                    media.append({**m, **v})
        except Exception as e:
            print(f"건너뜀 {Path(m['file']).name}: {e}", flush=True)
        if k % 5 == 4:
            say(f"사진·영상 살펴보는 중 {k + 1}/{len(plan['media'])}")
    if not media:
        raise SystemExit("쓸 수 있는 사진·영상이 없어요")

    # 비슷한 사진은 가장 좋은 한 장만
    media.sort(key=lambda m: -m["score"])
    kept = []
    for m in media:
        if m["kind"] == "photo" and any(k["kind"] == "photo" and np.count_nonzero(k["hash"] != m["hash"]) <= 6 for k in kept):
            continue
        if m["score"] < 0.25 and len(media) > 8:  # 너무 흐리거나 어두운 것
            continue
        kept.append(m)

    # 화면 방향: 데이트는 세로 사진이 많으면 세로(쇼츠형)
    portrait_n = sum(1 for m in kept if not m.get("landscape", True))
    vertical = kind == "date" and portrait_n > len(kept) / 2
    W, H = (1080, 1920) if vertical else (1920, 1080)

    # 길이: 데이트 60~90초, 여행 3~5분
    budget = 80 if kind == "date" else 260
    n_body = max(4, min(len(kept), int(budget / SHOT)))

    # 장소별 고르기: 장소마다 최소 1장, 나머지는 점수 순
    def when(m):
        return (m.get("taken") or "") or f"{m.get('day') or ''}T{items.get(m.get('item'), {}).get('time') or '99:99'}"
    by_place = {}
    for m in kept:
        by_place.setdefault(m.get("item") or f"day:{m.get('day') or ''}", []).append(m)
    chosen = [sorted(v, key=lambda m: -m["score"])[0] for v in by_place.values()]
    rest = sorted([m for m in kept if m not in chosen], key=lambda m: -m["score"])
    chosen += rest[: max(0, n_body - len(chosen))]
    chosen = sorted(chosen[:max(n_body, len(by_place))], key=when)

    # 인트로: 가장 좋은 컷 4~6개
    intro = sorted(kept, key=lambda m: -m["score"])[: (4 if kind == "date" else 6)]
    us = plan.get("us") or {}
    names = f"{us['a']} ♥ {us['b']}" if us.get("a") and us.get("b") else ""
    title = f"{names} in {plan.get('place')}" if names and plan.get("place") else (plan.get("title") or "우리의 하루")
    date_line = label_day(plan["start"]) + (f" – {label_day(plan['end'])}" if plan.get("end") and plan["end"] != plan["start"] else "")

    # ---- 장면 목록 먼저 만들고(무엇을, 어떤 글자로) → 길이는 음악 박자 또는 기본값으로
    plan_segs = []  # (media, 종류, 글자)
    for i, m in enumerate(intro):
        plan_segs.append((m, "intro" if i < len(intro) - 1 else "intro_last", {"title": title, "sub": date_line} if i >= 1 else {}))
    seen_place, seen_day, feel_done = set(), set(), set()
    notes = [v for v in (plan.get("notes") or {}).values() if v]
    for i, m in enumerate(chosen):
        it = items.get(m.get("item")) or {}
        ov = {}
        day = m.get("day") or it.get("day")
        if kind == "trip" and day and day not in seen_day:
            seen_day.add(day)
            ov["chapter"] = f"Day {len(seen_day)} · {label_day(day)}"
        if it and it["id"] not in seen_place:
            seen_place.add(it["id"])
            ov["place"], ov["area"] = it["name"], it.get("area")
        elif it and it["id"] not in feel_done and it.get("review"):
            feel_done.add(it["id"])
            ov["feel"] = it["review"]
        elif not it and notes and i % 4 == 2:
            ov["feel"] = notes.pop(0)
        plan_segs.append((m, "body", ov))
    plan_segs.append((None, "end", {}))

    song = plan.get("music")
    music_start = 0.0
    if song and Path(song).exists():
        say("노래 박자 분석 중")
        durs, music_start, plan_segs = beat_timeline(song, plan_segs)
    else:
        song = None
        base = {"intro": INTRO_SHOT, "intro_last": 2.6, "body": SHOT, "end": 5.0}
        durs = [base[kind_] for _, kind_, _ in plan_segs]

    segs = []
    for k, ((m, kind_, ovl), dur) in enumerate(zip(plan_segs, durs)):
        if k % 4 == 0:
            say(f"장면 만드는 중 {k + 1}/{len(plan_segs)}")
        ov = work / f"o{k:03d}.png"
        out = work / f"s{k:03d}.mp4"
        if kind_ == "end":
            cover = plan.get("cover_file") or max((x for x in kept if x["kind"] == "photo"), key=lambda x: x["score"], default={}).get("file")
            places = [items[i]["name"] for i in dict.fromkeys(x.get("item") for x in chosen) if i in items]
            img = work / "ending.jpg"
            ending_image(cover, W, H, img, plan.get("title") or title, date_line, int(plan.get("rating") or 0), places, names,
                         plan.get("music_credit") or "")
            overlay_png(W, H, ov)
            seg_photo(img, ov, dur, W, H, out)
        elif m["kind"] == "photo":
            overlay_png(W, H, ov, **ovl)
            img = work / f"p{k:03d}.jpg"
            prep_photo(m["file"], W, H, img)
            seg_photo(img, ov, dur, W, H, out, zoom_in=k % 2 == 0)
        else:
            overlay_png(W, H, ov, **ovl)
            length = min(dur, m["len"])
            seg_video(m["file"], m["start"] + (m["len"] - length) / 2, length, ov, W, H, out, pad_to=dur)
        segs.append(out)

    say("이어 붙이는 중")
    lst = work / "list.txt"
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in segs), encoding="utf-8")
    body = work / "body.mp4"
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(body)])
    total = float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(body)]).stdout.strip())

    say("음악 넣는 중")
    vfade = "[0:v]fade=t=in:st=0:d=0.6,fade=t=out:st=" + f"{max(0, total - 1.2):.2f}" + ":d=1.2[v]"
    if song:
        # 노래가 주인공: 박자에 맞춘 구간부터, 영상 속 소리는 작게 깔기
        af = (f"[1:a]atrim=start={music_start:.3f}:duration={total + 0.1:.3f},asetpts=PTS-STARTPTS,aresample=48000,"
              f"afade=t=in:d=0.4,afade=t=out:st={max(0, total - 2.5):.2f}:d=2.5[m];[0:a]volume=0.22[s];"
              f"[m][s]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a];" + vfade)
        music_in = song
    else:
        music_in = work / "music.wav"
        make_music(total, music_in, seed=abs(hash(plan.get("title", ""))) % 1000)
        # 영상 속 소리(말소리·현장음)가 나오면 음악이 알아서 작아짐 (sidechain) → 마지막에 음량 -21 LUFS로
        af = ("[1:a]volume=0.55[m];[m][0:a]sidechaincompress=threshold=0.03:ratio=8:attack=30:release=500[md];"
              "[0:a][md]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=" + f"{max(0, total - 2):.2f}" + ":d=2,"
              "loudnorm=I=-21:TP=-2:LRA=11[a];" + vfade)
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(body), "-i", str(music_in), "-filter_complex", af,
         "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out_path)])
    say(f"완료 {total:.0f}초 · 장면 {len(segs)}개 · {'세로' if vertical else '가로'}")
    print(json.dumps({"seconds": round(total, 1), "scenes": len(segs), "vertical": vertical, "width": W, "height": H}), flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
