# 영상 도구 위치 (노트북)

한글 경로에서는 PyTorch가 모델 파일을 못 열어서, 영상 도구는 영문 경로에 따로 둡니다.

- 파이썬 도구: `C:\tn-video\venv` (torch CPU, openai-whisper, faster-whisper, silero-vad, earshot, playwright, yt-dlp, opencv-python, pillow)
- 모델 캐시: `C:\tn-video\cache` (실행 전 `TORCH_HOME`, `HF_HOME`, `XDG_CACHE_HOME`을 이 아래로)
- Remotion / HyperFrames: `C:\tn-video\motion` (npm)
- FFmpeg 9.1 (winget Gyan.FFmpeg), Blender 5.3, Vrew — 시스템 설치
- 참고 영상 분석본: `C:\tn-video\ref` (저장소에 올리지 않음)

스타일 기준: [STYLE_GUIDE.md](STYLE_GUIDE.md)
