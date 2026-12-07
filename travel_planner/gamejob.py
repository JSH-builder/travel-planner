"""리듬 게임 노래 준비: 노래마다 박자표(tools/game/make_chart.py)와 게임 구간 소리(약 100초)를 만들어
구간 소리는 드라이브 희희락락/게임 폴더에, 박자표 목록은 worker_state 'game_songs'에 올린다 (앱이 읽어서 게임).

노래: C:\\tn-video\\game-music (무료 게임 음악) + C:\\tn-video\\music (영상 노래 · 앱에서 올린 내 노래)
"""

import json
import os
import shutil
import subprocess
import time
from pathlib import Path

import requests

from .cloud import Cloud, CloudError
from .videojob import AUDIO_EXT, GAPI, FOLDER, MUSIC_DIR, ROOT, TN, VIDEO_PY, _drive, _ffmpeg_dir, _gfind, credits

GAME_DIR = TN / "game-music"
STATE = TN / "game-charts.json"  # 노래 경로 → {mtime, id, chart}
SCRIPT = ROOT / "tools" / "game" / "make_chart.py"
_last = [0.0]


def _songs() -> dict[str, Path]:
    out = {}
    for d, tag in ((GAME_DIR, "game"), (MUSIC_DIR, "music")):
        if d.exists():
            for f in d.iterdir():
                if f.suffix.lower() in AUDIO_EXT:
                    out[f"{tag}/{f.name}"] = f
    return out


def _title(key: str) -> tuple[str, str]:
    """(보이는 이름, 설명)"""
    name = Path(key).stem
    if key.startswith("game/"):
        return name, "무료 게임 음악"
    if name.startswith("[무료·"):
        mood, _, rest = name[4:].partition("]")
        return rest.strip(), f"무료 음악 · {mood}"
    return name, "내 노래"


def _folder(cloud: Cloud, token: str) -> str:
    have = _gfind(token, f"name = '게임' and mimeType = '{FOLDER}' and trashed = false")
    if have:
        return have
    _drive(cloud, action="music_list")  # 희희락락 폴더 확인
    root = _gfind(token, f"name = '희희락락' and mimeType = '{FOLDER}' and trashed = false")
    r = requests.post(f"{GAPI}/drive/v3/files?fields=id", json={"name": "게임", "mimeType": FOLDER, **({"parents": [root]} if root else {})},
                      headers={"Authorization": f"Bearer {token}"}, timeout=30)
    r.raise_for_status()
    return r.json()["id"]


def sync_game(cloud: Cloud) -> None:
    """새로 넣은 노래의 박자표를 만들고, 지운 노래는 목록에서 뺌 (3분마다)"""
    if time.monotonic() - _last[0] < 180 or not VIDEO_PY.exists():
        return
    _last[0] = time.monotonic()
    try:
        have = json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        have = {}
    now = _songs()
    gone = [k for k in have if k != "_published" and k not in now]
    todo = [k for k, f in now.items() if k not in have or have[k].get("mtime") != f.stat().st_mtime]
    if not gone and not todo and have.get("_published"):
        return
    try:
        token = _drive(cloud, action="token")["access_token"]
    except Exception:
        return
    stale = [have.pop(k)["id"] for k in gone if have.get(k, {}).get("id")]
    if todo:
        try:
            folder = _folder(cloud, token)
        except Exception:
            return
        ffdir = _ffmpeg_dir()
        env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PATH": ffdir + os.pathsep + os.environ.get("PATH", ""),
               "XDG_CACHE_HOME": str(TN / "cache")}
        work = TN / "work" / "_game"
        for k in todo[:6]:  # 한 번에 너무 오래 붙잡지 않게 6곡씩
            shutil.rmtree(work, ignore_errors=True)
            src = work / f"src{now[k].suffix.lower()}"  # 한글 이름도 문제없게 영문 이름으로 복사
            work.mkdir(parents=True)
            shutil.copy(now[k], src)
            r = subprocess.run([str(VIDEO_PY), str(SCRIPT), str(src), str(work)], env=env, capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=600)
            if r.returncode != 0 or not (work / "chart.json").exists():
                have[k] = {"mtime": now[k].stat().st_mtime, "id": None, "error": (r.stdout + r.stderr).strip()[-200:]}
                continue
            try:
                meta = {"name": f"게임_{Path(k).stem}.mp3", "parents": [folder]}
                up = requests.post(f"{GAPI}/upload/drive/v3/files?uploadType=multipart&fields=id",
                                   headers={"Authorization": f"Bearer {token}"}, timeout=300,
                                   files={"metadata": (None, json.dumps(meta), "application/json; charset=UTF-8"),
                                          "file": ("clip.mp3", (work / "clip.mp3").read_bytes(), "audio/mpeg")})
                up.raise_for_status()
            except Exception:
                continue
            if have.get(k, {}).get("id"):
                stale.append(have[k]["id"])
            have[k] = {"mtime": now[k].stat().st_mtime, "id": up.json()["id"],
                       "chart": json.loads((work / "chart.json").read_text(encoding="utf-8"))}
        shutil.rmtree(work, ignore_errors=True)
        if len(todo) > 6:
            _last[0] = 0.0  # 남은 노래는 다음 차례에 바로
    if stale:
        try:
            _drive(cloud, action="delete", ids=stale)
        except Exception:
            pass
    cred = credits()
    listing = []
    for k, v in have.items():
        if k == "_published" or not v.get("id"):
            continue
        title, sub = _title(k)
        credit = cred.get(Path(k).name) or (f'"{Path(k).stem}" Kevin MacLeod (incompetech.com) · CC BY 4.0' if k.startswith("game/") else "")
        listing.append({"key": k, "title": title, "sub": sub, "audio": f"gd:{v['id']}", "credit": credit, **v["chart"]})
    listing.sort(key=lambda x: (x["sub"] != "내 노래", x["sub"] != "무료 게임 음악", x["bpm"]))
    try:
        cloud.owner_rpc("set_worker_state", p_key="game_songs", p_value=listing)
        have["_published"] = True
    except CloudError:
        have.pop("_published", None)
    STATE.write_text(json.dumps(have, ensure_ascii=False), encoding="utf-8")
