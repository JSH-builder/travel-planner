# 영상 도구 위치 (노트북)

한글 경로에서는 PyTorch가 모델 파일을 못 열어서, 영상 도구는 영문 경로에 따로 둡니다.

- 파이썬 도구: `C:\tn-video\venv` (torch CPU, openai-whisper, faster-whisper, silero-vad, earshot, playwright, yt-dlp, opencv-python, pillow)
- 모델 캐시: `C:\tn-video\cache` (실행 전 `TORCH_HOME`, `HF_HOME`, `XDG_CACHE_HOME`을 이 아래로)
- Remotion / HyperFrames: `C:\tn-video\motion` (npm)
- FFmpeg 9.1 (winget Gyan.FFmpeg), Blender 5.3, Vrew — 시스템 설치
- 참고 영상 분석본: `C:\tn-video\ref` (저장소에 올리지 않음)

스타일 기준: [STYLE_GUIDE.md](STYLE_GUIDE.md)

## 노래 (C:\tn-video\music)
- **무료 음악**: `[무료·설렘|신남|잔잔] 제목.mp3` — Kevin MacLeod (incompetech.com), CC BY 4.0. 출처 문구는 `credits.json`에 있고, 그 노래로 만든 영상은 엔딩 카드 아래에 출처가 작게 들어간다.
- **내 노래**: 앱 '추억 영상 만들기 → 내 노래 추가'로 올리면 드라이브 `희희락락/음악`에 저장 → 작업기가 1분마다 받아 옴 (`.drive_synced.json`). 드라이브에서 지우면 여기서도 지워진다.
- 노래 파일 자체는 저장소에 올리지 않는다.
