"""추억 영상 작업: 앱의 '추억 영상 만들기' → 원본 사진·영상을 드라이브에서 받아 → tools/video/make_video.py →
드라이브(그 데이트·여행 폴더)에 올리고 앨범에 '🎬 추억 영상'으로 등록.

영상 도구는 한글 경로를 못 다뤄서 C:\\tn-video 에서 돈다 (video/README.md). 사진·영상은 이 노트북 밖으로 보내지 않는다.
"""

import json
import os
import shutil
import subprocess
import time
from datetime import date
from pathlib import Path

import requests
from PIL import Image

from .cloud import Cloud, CloudError

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "video" / "make_video.py"
TN = Path(r"C:\tn-video")
VIDEO_PY = TN / "venv" / "Scripts" / "python.exe"
CAPTION = "🎬 추억 영상"
MAX_PHOTOS, MAX_VIDEOS = 150, 25
MUSIC_DIR = TN / "music"  # 영상에 쓸 노래 (개인용, 직접 넣어 둔 파일)
AUDIO_EXT = {".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg"}
SPOTS = {"photo", "food", "cafe", "place", "landmark", "activity", "bar", "schedule"}


class VideoError(RuntimeError):
    pass


def _drive(cloud: Cloud, **body) -> dict:
    r = requests.post(f"{cloud.url}/functions/v1/drive", json={**body, "owner_key": cloud.owner_key},
                      headers={"apikey": cloud.key, "Content-Type": "application/json"}, timeout=120)
    data = r.json() if r.content else {}
    if not r.ok:
        raise CloudError(f"드라이브 요청 실패 ({r.status_code}): {data.get('error', r.text[:200])}")
    return data


def _ffmpeg_dir() -> str:
    found = shutil.which("ffmpeg")
    if found:
        return str(Path(found).parent)
    for p in (Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages").glob("Gyan.FFmpeg*/ffmpeg-*/bin"):
        return str(p)
    raise VideoError("FFmpeg를 찾지 못했어요 (winget install Gyan.FFmpeg)")


def _taken(path: Path, kind: str, ffdir: str) -> str:
    """찍은 시각 (사진 EXIF / 영상 creation_time). 모르면 빈 값"""
    try:
        if kind == "photo":
            exif = Image.open(path).getexif()
            raw = exif.get_ifd(0x8769).get(36867) or exif.get(306)
            if raw:
                d, t = str(raw).split(" ")[:2]
                return f"{d.replace(':', '-')}T{t}"
        else:
            r = subprocess.run([str(Path(ffdir) / "ffprobe.exe"), "-v", "error", "-show_entries", "format_tags=creation_time",
                                "-of", "default=nw=1:nk=1", str(path)], capture_output=True, text=True, timeout=30)
            if r.stdout.strip():
                return r.stdout.strip()[:19]
    except Exception:
        pass
    return ""


def _download(cloud: Cloud, path: str, dest: Path, token: str) -> None:
    if path.startswith("gd:"):
        url = f"https://www.googleapis.com/drive/v3/files/{path[3:]}?alt=media"
        headers = {"Authorization": f"Bearer {token}"}
    else:
        url = f"{cloud.url}/storage/v1/object/public/photos/{path}"
        headers = {}
    with requests.get(url, headers=headers, stream=True, timeout=300) as r:
        if not r.ok:
            raise VideoError(f"원본을 받지 못했어요 ({r.status_code})")
        with open(dest, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)


def songs() -> list[str]:
    """노래 폴더의 파일 이름 (최근에 넣은 것부터)"""
    if not MUSIC_DIR.exists():
        return []
    files = [f for f in MUSIC_DIR.iterdir() if f.suffix.lower() in AUDIO_EXT]
    return [f.name for f in sorted(files, key=lambda f: -f.stat().st_mtime)]


MIME_EXT = {"audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/aac": ".aac",
            "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/flac": ".flac", "audio/x-flac": ".flac", "audio/ogg": ".ogg"}
SYNC_FILE = MUSIC_DIR / ".drive_synced.json"  # 드라이브 파일 id → 받아 둔 파일 이름
_synced = [0.0]


def credits() -> dict:
    """무료 음악(CC BY)의 출처 표시 문구 (파일 이름 → 문구)"""
    try:
        return json.loads((MUSIC_DIR / "credits.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _safe_name(name: str, mime: str, taken: set) -> str:
    stem, ext = os.path.splitext(name)
    if ext.lower() not in AUDIO_EXT:
        stem, ext = name, MIME_EXT.get(mime, ".mp3")
    stem = "".join(" " if c in '\\/:*?"<>|' else c for c in stem).strip()[:80] or "노래"
    out, k = f"{stem}{ext.lower()}", 2
    while out.lower() in taken:
        out, k = f"{stem} ({k}){ext.lower()}", k + 1
    return out


def sync_music(cloud: Cloud) -> None:
    """앱에서 올린 노래(드라이브 희희락락/음악)를 노래 폴더로 받아 오기. 드라이브에서 지운 노래는 여기서도 지움 (1분마다)"""
    if time.monotonic() - _synced[0] < 60:
        return
    _synced[0] = time.monotonic()
    try:
        files = _drive(cloud, action="music_list").get("files") or []
    except Exception:
        return
    try:
        done = json.loads(SYNC_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        done = {}
    ids = {f["id"] for f in files}
    changed = False
    for fid in [k for k in done if k not in ids]:
        (MUSIC_DIR / done.pop(fid)).unlink(missing_ok=True)
        changed = True
    new = [f for f in files if f["id"] not in done and (f.get("mimeType") or "").startswith("audio/")]
    if new:
        MUSIC_DIR.mkdir(parents=True, exist_ok=True)
        try:
            token = _drive(cloud, action="token")["access_token"]
        except Exception:
            return
        for f in reversed(new):  # 먼저 올린 것부터 받아서, 마지막에 올린 노래가 목록 맨 위
            name = _safe_name(f["name"], f.get("mimeType") or "", {p.name.lower() for p in MUSIC_DIR.iterdir()})
            tmp = MUSIC_DIR / f".{f['id']}.part"
            try:
                _download(cloud, f"gd:{f['id']}", tmp, token)
                tmp.replace(MUSIC_DIR / name)
            except Exception:
                tmp.unlink(missing_ok=True)
                continue
            done[f["id"]] = name
            changed = True
    if changed:
        SYNC_FILE.write_text(json.dumps(done, ensure_ascii=False), encoding="utf-8")
        _published[1] = 0.0  # 목록 바로 다시 알림


PREVIEW_FILE = MUSIC_DIR / ".previews.json"  # 노래 이름 → {id, mtime}
FOLDER = "application/vnd.google-apps.folder"
GAPI = "https://www.googleapis.com"
_previewed = [0.0]


def _gfind(token: str, q: str) -> str | None:
    r = requests.get(f"{GAPI}/drive/v3/files", params={"q": q, "fields": "files(id)", "pageSize": 1},
                     headers={"Authorization": f"Bearer {token}"}, timeout=30)
    r.raise_for_status()
    files = r.json().get("files") or []
    return files[0]["id"] if files else None


def _preview_folder(cloud: Cloud, token: str) -> str:
    """드라이브 희희락락/음악/미리듣기 폴더 (없으면 만듦)"""
    have = _gfind(token, f"name = '미리듣기' and mimeType = '{FOLDER}' and trashed = false")
    if have:
        return have
    _drive(cloud, action="music_list")  # 음악 폴더가 없으면 서버가 만들어 둠
    parent = _gfind(token, f"name = '음악' and mimeType = '{FOLDER}' and trashed = false")
    r = requests.post(f"{GAPI}/drive/v3/files?fields=id", json={"name": "미리듣기", "mimeType": FOLDER, **({"parents": [parent]} if parent else {})},
                      headers={"Authorization": f"Bearer {token}"}, timeout=30)
    r.raise_for_status()
    return r.json()["id"]


def _clip(song: Path, out: Path) -> None:
    """15초 미리 듣기: 곡의 30% 지점(최대 60초)부터, 앞뒤 살짝 페이드"""
    ffdir = _ffmpeg_dir()
    dur = 0.0
    try:
        r = subprocess.run([str(Path(ffdir) / "ffprobe.exe"), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(song)],
                           capture_output=True, text=True, timeout=30)
        dur = float(r.stdout.strip() or 0)
    except (ValueError, subprocess.SubprocessError):
        pass
    start = min(60.0, dur * 0.3) if dur > 20 else 0.0
    subprocess.run([str(Path(ffdir) / "ffmpeg.exe"), "-y", "-loglevel", "error", "-ss", f"{start:.1f}", "-t", "15", "-i", str(song),
                    "-af", "afade=t=in:d=0.5,afade=t=out:st=13.5:d=1.5", "-ac", "2", "-b:a", "96k", str(out)],
                   check=True, timeout=120)


def sync_previews(cloud: Cloud) -> None:
    """노래마다 15초 미리 듣기를 드라이브에 올리고 목록을 앱에 알림 (2분마다, 바뀐 것만)"""
    if time.monotonic() - _previewed[0] < 120:
        return
    _previewed[0] = time.monotonic()
    try:
        have = json.loads(PREVIEW_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        have = {}
    now = {f: (MUSIC_DIR / f).stat().st_mtime for f in songs()}
    gone = [k for k in have if not k.startswith("_") and k not in now]
    todo = [f for f in now if f not in have or have[f].get("mtime") != now[f]]
    if not gone and not todo and have.get("_published"):
        return
    try:
        token = _drive(cloud, action="token")["access_token"]
    except Exception:
        return
    stale = [have.pop(k)["id"] for k in gone if have.get(k, {}).get("id")]
    if todo:
        try:
            folder = _preview_folder(cloud, token)
        except Exception:
            return
        tmp = TN / "work" / "_preview.mp3"
        tmp.parent.mkdir(parents=True, exist_ok=True)
        for f in todo:
            try:
                _clip(MUSIC_DIR / f, tmp)
                meta = {"name": f"미리듣기_{Path(f).stem}.mp3", "parents": [folder]}
                r = requests.post(f"{GAPI}/upload/drive/v3/files?uploadType=multipart&fields=id",
                                  headers={"Authorization": f"Bearer {token}"}, timeout=120,
                                  files={"metadata": (None, json.dumps(meta), "application/json; charset=UTF-8"),
                                         "file": ("p.mp3", tmp.read_bytes(), "audio/mpeg")})
                r.raise_for_status()
            except Exception:
                continue
            if have.get(f, {}).get("id"):
                stale.append(have[f]["id"])
            have[f] = {"id": r.json()["id"], "mtime": now[f]}
        tmp.unlink(missing_ok=True)
    if stale:
        try:
            _drive(cloud, action="delete", ids=stale)
        except Exception:
            pass
    try:
        cloud.owner_rpc("set_worker_state", p_key="previews",
                        p_value={k: f"gd:{v['id']}" for k, v in have.items() if not k.startswith("_")})
        have["_published"] = True
    except CloudError:
        have.pop("_published", None)
    PREVIEW_FILE.write_text(json.dumps(have, ensure_ascii=False), encoding="utf-8")


_published = [None, 0.0]


def publish_songs(cloud: Cloud) -> None:
    """앱에서 고를 수 있게 노래 목록을 서버에 알림 (바뀌었거나 10분마다)"""
    now = songs()
    if now == _published[0] and time.monotonic() - _published[1] < 600:
        return
    try:
        cloud.owner_rpc("set_worker_state", p_key="songs", p_value=now)
        _published[0], _published[1] = now, time.monotonic()
    except CloudError:
        pass


def pick_song(choice: str | None) -> Path | None:
    """'none' = 직접 만든 잔잔한 음악, 이름 = 그 노래, 빈 값 = 가장 최근에 넣은 노래"""
    if choice == "none":
        return None
    names = songs()
    if choice and choice in names:
        return MUSIC_DIR / choice
    return MUSIC_DIR / names[0] if names else None


def make(cloud: Cloud, trip_id: str, data: dict, on_progress, should_cancel, upload: bool = True, params: dict | None = None) -> dict:
    if not VIDEO_PY.exists():
        raise VideoError("영상 도구가 아직 설치되지 않았어요 (C:\\tn-video)")
    trip = data["trip"]
    media = [m for m in data.get("media") or [] if m.get("kind") in ("photo", "video") and (m.get("caption") or "") != CAPTION]
    if not media:
        raise VideoError("사진·영상이 아직 없어요. 앨범이나 코스에 먼저 올려 주세요")
    photos = [m for m in media if m["kind"] == "photo"][-MAX_PHOTOS:]
    videos = [m for m in media if m["kind"] == "video"][-MAX_VIDEOS:]

    work = TN / "work" / trip_id
    shutil.rmtree(work, ignore_errors=True)
    (work / "src").mkdir(parents=True)
    ffdir = _ffmpeg_dir()
    token = _drive(cloud, action="token")["access_token"]

    files, items = [], {i["id"]: i for i in data.get("items") or []}
    todo = photos + videos
    for k, m in enumerate(todo):
        if should_cancel():
            raise VideoError("취소됨")
        ext = ".mp4" if m["kind"] == "video" else ".jpg"
        dest = work / "src" / f"{k:04d}{ext}"
        try:
            _download(cloud, m["path"], dest, token)
        except Exception as e:
            on_progress(f"원본 하나를 건너뛰어요 ({e})")
            continue
        it = items.get(m.get("item_id")) or {}
        files.append({"file": str(dest), "kind": m["kind"], "day": m.get("day_date") or it.get("day_date"),
                      "item": m.get("item_id"), "taken": _taken(dest, m["kind"], ffdir), "path": m["path"]})
        if k % 5 == 4 or k == len(todo) - 1:
            on_progress(f"🎬 원본 받는 중 {k + 1}/{len(todo)}")

    if not files:
        raise VideoError("원본 사진·영상을 받지 못했어요")
    us = {}
    try:
        us = (cloud.rpc("life_home", p_today=date.today().isoformat()) or {}).get("us") or {}
    except CloudError:
        pass
    review = (trip.get("summary") or {}).get("review") or {}
    cover = next((f["file"] for f in files if f["path"] == trip.get("cover_path")), None)
    plan = {
        "kind": trip.get("kind") if trip.get("kind") in ("date", "trip") else "trip",
        "title": trip["title"], "place": trip.get("destination") or "", "us": {"a": us.get("a"), "b": us.get("b")},
        "start": trip.get("start_date") or (files[0].get("day") or date.today().isoformat()),
        "end": trip.get("end_date") or trip.get("start_date"),
        "rating": review.get("rating") or 0, "notes": review.get("notes") or {}, "cover_file": cover,
        "items": [{"id": i["id"], "name": i["name"], "area": i.get("area"), "day": i.get("day_date"), "time": i.get("time"),
                   "review": i.get("review"), "rating": i.get("rating")} for i in items.values() if i.get("category") in SPOTS],
        "media": [{k: v for k, v in f.items() if k != "path"} for f in files],
    }
    song = pick_song((params or {}).get("music"))
    if song:
        local = work / f"song{song.suffix.lower()}"  # 한글 파일 이름도 문제없게 영문 이름으로 복사
        shutil.copy(song, local)
        plan["music"] = str(local)
        credit = credits().get(song.name)
        if credit:
            plan["music_credit"] = f"♪ {credit}"
        on_progress(f"🎵 {song.stem}에 맞춰 편집해요")
    plan_path = work / "plan.json"
    plan_path.write_text(json.dumps(plan, ensure_ascii=False), encoding="utf-8")
    out = work / "memory.mp4"

    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PATH": ffdir + os.pathsep + os.environ.get("PATH", ""),
           "TORCH_HOME": str(TN / "cache" / "torch"), "HF_HOME": str(TN / "cache" / "hf"), "XDG_CACHE_HOME": str(TN / "cache")}
    proc = subprocess.Popen([str(VIDEO_PY), str(SCRIPT), str(plan_path), str(out)], cwd=str(work), env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    tail, info, last_check = [], {}, time.monotonic()
    for line in proc.stdout:
        line = line.rstrip()
        tail = (tail + [line])[-20:]
        if line.startswith("PROGRESS "):
            on_progress(f"🎬 {line[9:]}")
        elif line.startswith("{"):
            try:
                info = json.loads(line)
            except json.JSONDecodeError:
                pass
        if time.monotonic() - last_check > 5:
            last_check = time.monotonic()
            if should_cancel():
                proc.kill()
                raise VideoError("취소됨")
    if proc.wait() != 0 or not out.exists():
        raise VideoError("영상 만들기 실패: " + " / ".join(tail[-4:]))

    if not upload:  # 시험용: 올리지 않고 파일 위치만
        return {**info, "file": str(out)}
    on_progress("🎬 드라이브에 올리는 중")
    size = out.stat().st_size
    name = f"추억영상_{trip['title']}_{plan['start']}.mp4".replace("/", " ")
    up = _drive(cloud, action="upload", trip=trip_id, title=trip["title"], name=name, mime="video/mp4", size=size)
    with open(out, "rb") as f:
        r = requests.put(up["upload_url"], data=f, headers={"Content-Type": "video/mp4", "Content-Length": str(size)}, timeout=1800)
    if not r.ok:
        raise VideoError(f"드라이브 업로드 실패 ({r.status_code})")
    file_id = r.json()["id"]
    cloud.rpc("add_media", p_trip=trip_id, p_item=None, p_kind="video", p_path=f"gd:{file_id}", p_caption=CAPTION,
              p_by="희희락락", p_day=plan["start"])
    shutil.rmtree(work / "build", ignore_errors=True)
    return info
