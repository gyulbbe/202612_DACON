# 앞뒤 앱 (1차 판)

공고의 어긋난 사실을 찾아 맞추는 웹 앱입니다. React, TypeScript, Vite, Tailwind CSS로 만들었고 서버 없이 정적 파일로 움직입니다. 눌러 보는 순서는 [맨 위의 README](../../README.md)에 있습니다.

```bash
npm ci
npm run dev      # http://localhost:5173
npm run build    # dist/
npm run check    # 타입 검사, 정적 검사, 자동 시험
```

Node 22.14 이상이 필요합니다. Windows에서 그보다 낮은 버전은 한글이 든 폴더에서 멈춥니다.

| 폴더 | 하는 일 |
| --- | --- |
| `src/engine` | AI 없이 하는 일. 글을 줄로 나누고, 값을 읽고, 비교하고, 고칩니다. |
| `src/ai` | AI에게 묻는 말, 답을 공고의 줄과 잇는 일, 저장된 답 |
| `src/state` | 정한 것, 되돌리기, 화면에 보일 것을 계산 |
| `src/ui` | 화면. 정하기, 맞추기, 문의함, 기록 |
| `src/data` | 체험 공고, 저장된 AI 판정, 시험 성적 |
| `worker` | 붙여 넣은 공고도 AI가 읽게 할 서버의 초안. 아직 연결하지 않았습니다. |
| `tests` | 자동 시험 |
| `scripts` | 채점, 예시 공고의 AI 답 저장, 눌러 보는 확인 |
