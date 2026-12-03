"""모든 여행의 id(공유 링크)와 파일 경로를 새로 발급한다 (소유자 PC에서 한 번).

예전 링크·사진 주소가 밖에 알려졌을 수 있을 때 쓴다. 실행 뒤에는 예전 공유 링크가 열리지 않으니
동행자에게 새 링크(앱 메뉴 → 공유 링크 복사)를 다시 보내야 한다.

  python tools/rotate_trips.py          # 확인만 (무엇이 바뀌는지)
  python tools/rotate_trips.py --run    # 실행

파일은 서버 함수(supabase/functions/files)가 새 폴더로 옮기고, 예약·바우처 원본은 비공개 저장소로 옮긴다.
중간에 실패하면 DB는 그대로이고, 다시 실행하면 남은 파일만 옮긴다 (data/rotate_pending.json).
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from travel_planner.__main__ import cloud_from_env  # noqa: E402

PENDING = Path(__file__).resolve().parent.parent / "data" / "rotate_pending.json"


def main() -> None:
    run = "--run" in sys.argv
    cloud = cloud_from_env()
    trips = cloud.owner_rpc("list_trips") or []
    pending = json.loads(PENDING.read_text(encoding="utf-8")) if PENDING.exists() else {}
    print(f"여행 {len(trips)}개" + ("" if run else " (확인만 — 실행하려면 --run)"))
    for t in trips:
        name = t["title"]
        if not run:
            print(f"  · {name}: 사진·영상 {t['media']}개 + 스팟 사진·바우처 파일을 새 폴더로")
            continue
        body = {"action": "rotate", "trip": t["id"], "owner_key": cloud.owner_key}
        if pending.get(t["id"]):
            body["new_id"] = pending[t["id"]]  # 지난번에 중간까지 옮긴 것 이어서
        res = cloud.files_fn(**body)
        if res.get("ok"):
            pending.pop(t["id"], None)
            print(f"  ✓ {name}: 파일 {res['moved']}개 옮김 · 새 id {res['new_id'][:8]}…")
        else:
            pending[t["id"]] = res.get("new_id")
            print(f"  ✗ {name}: {res.get('moved')}개 옮김, 실패 {len(res.get('failed') or [])}건 — 다시 실행하면 이어서 해요")
            for f in (res.get("failed") or [])[:5]:
                print(f"      {f}")
        PENDING.parent.mkdir(exist_ok=True)
        PENDING.write_text(json.dumps(pending), encoding="utf-8")
    if run and not pending:
        PENDING.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
