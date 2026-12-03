"""Supabase RPC 호출 (표준 라이브러리만 사용)."""

import json
import urllib.error
import urllib.request


class CloudError(RuntimeError):
    pass


class Cloud:
    def __init__(self, url: str, key: str, owner_key: str = ""):
        self.url = url.rstrip("/")
        self.key = key
        self.owner_key = owner_key

    def _headers(self) -> dict:
        headers = {"apikey": self.key, "Content-Type": "application/json"}
        # 작업기는 구글 로그인 대신 소유자 키로 통과 (DB 잠금 _gate·서버 함수가 확인)
        if self.owner_key:
            headers["x-owner-key"] = self.owner_key
        # 예전 형식(JWT) anon 키는 Authorization에도 넣는다. 새 형식(sb_publishable_...)은 넣으면 안 됨
        if not self.key.startswith("sb_"):
            headers["Authorization"] = f"Bearer {self.key}"
        return headers

    def rpc(self, fn: str, **params):
        req = urllib.request.Request(
            f"{self.url}/rest/v1/rpc/{fn}",
            data=json.dumps(params, ensure_ascii=False).encode("utf-8"),
            headers=self._headers(),
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                body = res.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            try:
                detail = json.loads(detail).get("message", detail)
            except json.JSONDecodeError:
                pass
            raise CloudError(f"{fn} 실패 ({e.code}): {detail}") from None
        except urllib.error.URLError as e:
            raise CloudError(f"Supabase에 연결할 수 없습니다: {e.reason}") from None
        return json.loads(body) if body else None

    def owner_rpc(self, fn: str, **params):
        return self.rpc(fn, p_owner_key=self.owner_key, **params)

    # ---------- 사진 저장소 ----------
    def upload(self, path: str, data: bytes, content_type: str) -> None:
        headers = {k: v for k, v in self._headers().items() if k != "Content-Type"}
        req = urllib.request.Request(f"{self.url}/storage/v1/object/photos/{path}", data=data, method="POST",
                                     headers={**headers, "Content-Type": content_type})
        try:
            with urllib.request.urlopen(req, timeout=60):
                pass
        except urllib.error.HTTPError as e:
            raise CloudError(f"사진 올리기 실패 ({e.code}): {e.read().decode('utf-8', 'replace')[:200]}") from None
        except urllib.error.URLError as e:
            raise CloudError(f"Supabase에 연결할 수 없습니다: {e.reason}") from None

    # ---------- 파일 서버 함수 (저장소 목록·지우기·바우처 원본은 여기서만) ----------
    def files_fn(self, **body):
        req = urllib.request.Request(f"{self.url}/functions/v1/files", data=json.dumps(body).encode(), method="POST",
                                     headers=self._headers())
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                return json.loads(res.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            try:
                detail = json.loads(detail).get("error", detail)
            except json.JSONDecodeError:
                pass
            raise CloudError(f"파일 요청 실패 ({e.code}): {detail}") from None
        except urllib.error.URLError as e:
            raise CloudError(f"Supabase에 연결할 수 없습니다: {e.reason}") from None

    def delete_files(self, paths: list[str]) -> None:
        by_trip: dict[str, list[str]] = {}
        for p in filter(None, paths):
            by_trip.setdefault(p.split("/")[0], []).append(p)
        for trip, lst in by_trip.items():
            try:
                self.files_fn(action="delete", trip=trip, paths=lst, owner_key=self.owner_key)
            except CloudError:
                pass

    def doc_url(self, trip: str, path: str) -> str:
        """비공개 저장소의 바우처 원본을 내려받을 1시간짜리 주소."""
        url = (self.files_fn(action="sign", trip=trip, paths=[path]).get("urls") or {}).get(path)
        if not url:
            raise CloudError("바우처 파일 주소를 받지 못했어요")
        return url
