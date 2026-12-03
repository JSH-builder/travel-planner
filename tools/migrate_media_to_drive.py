"""앨범 사진·영상을 Supabase 저장소에서 소유자 구글 드라이브로 옮긴다 (소유자 PC에서).

  python tools/migrate_media_to_drive.py          # 확인만
  python tools/migrate_media_to_drive.py --run    # 실행

- 드라이브에 올린 뒤 내용(바이트)이 같은지 확인하고 나서 DB 경로를 'gd:파일ID'로 바꾼다 (표지·대표 사진도 같이)
- Supabase의 원본은 지우지 않는다 (확인 후 따로 정리)
- 이미 옮긴 것(gd:)은 건너뛴다 → 중간에 멈춰도 다시 실행하면 남은 것만
"""
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from travel_planner.__main__ import cloud_from_env  # noqa: E402


def main() -> None:
    run = "--run" in sys.argv
    c = cloud_from_env()

    def drive(**body):
        req = urllib.request.Request(f"{c.url}/functions/v1/drive", method="POST",
                                     data=json.dumps({**body, "owner_key": c.owner_key}).encode(),
                                     headers={"apikey": c.key, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read())

    for t in c.owner_rpc("list_trips") or []:
        d = c.rpc("get_trip", p_trip=t["id"]) or {}
        todo = [m for m in d.get("media", []) if not str(m["path"]).startswith("gd:")]
        print(f"{t['title']}: 옮길 것 {len(todo)}개" + ("" if run else " (확인만 — 실행하려면 --run)"))
        if not run:
            continue
        token = drive(action="token")["access_token"]
        ok = 0
        for i, m in enumerate(todo, 1):
            src = f"{c.url}/storage/v1/object/public/photos/{urllib.request.quote(m['path'])}"
            data = urllib.request.urlopen(src, timeout=120).read()
            mime = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif",
                    "mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm"}.get(m["path"].rsplit(".", 1)[-1].lower(), "image/jpeg")
            name = f"{(m.get('day_date') or 'photo')}_{i:03d}.{m['path'].rsplit('.', 1)[-1]}"
            up = drive(action="upload", trip=t["id"], title=t["title"], name=name, mime=mime, size=len(data))["upload_url"]
            req = urllib.request.Request(up, data=data, method="PUT", headers={"Content-Type": mime})
            fid = json.loads(urllib.request.urlopen(req, timeout=300).read())["id"]
            # 올라간 내용이 같은지 확인한 뒤에만 경로 바꾸기
            chk = urllib.request.Request(f"https://www.googleapis.com/drive/v3/files/{fid}?alt=media",
                                         headers={"Authorization": f"Bearer {token}"})
            same = hashlib.sha256(urllib.request.urlopen(chk, timeout=300).read()).digest() == hashlib.sha256(data).digest()
            if not same:
                print(f"  ✗ {i}: 내용이 달라 경로를 바꾸지 않았어요")
                continue
            c.owner_rpc("set_media_path", p_media=m["id"], p_path=f"gd:{fid}")
            ok += 1
            print(f"  ✓ {i}/{len(todo)}")
        print(f"  완료: {ok}/{len(todo)}개 (Supabase 원본은 그대로 남아 있어요)")


if __name__ == "__main__":
    main()
