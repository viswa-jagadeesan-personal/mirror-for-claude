# GeekNews "Show GN" + 디스콰이엇 메이커로그 (ko)

게시 메모 (올리기 전에 삭제):
- GeekNews 규칙: 직접 만든 프로젝트는 반드시 **Show** 로 제출 (News 로 올리면 삭제될 수 있음).
  가입 없이 써볼 수 있어야 함 (zip / 마켓플레이스 OK). YouTube 링크 불가. 같은 프로젝트 재제출은 일정 기간 금지.
- 새 계정은 첫 글까지 대기 기간이 있음 (로그인 후 제출 페이지에 표시).
- 앱 UI 에는 아직 한국어가 없음: 솔직하게 적었음. (가능하면 출시 전에 web_i18n.json 에 ko 추가)
- "오픈소스" 라고 쓰지 않기 (PolyForm Noncommercial, 소스 공개).
- 비슷한 도구 session-hub (세션 찾기·재개) 가 최근 Show GN 에 있었음: 차이점은 "실시간 상태 + 승인/거부 응답".

---

## GeekNews (https://news.hada.io/write → Show)

**제목:**
`Show GN: Mirror for Claude - 모든 Claude Code 세션을 실시간으로 보고, 작은 창·터미널·폰에서 바로 승인/거부 (베타)`

**URL:** `https://github.com/viswa-jagadeesan-personal/mirror-for-claude`

**본문:**

Claude Code 세션을 여러 개 동시에 돌리다 보면, 하나가 "이 명령을 실행할까요?" 에서 10분째 멈춰 있는 걸 모르고 지나치는 일이 많아서 만들었습니다.

- 모든 Claude Code 세션(터미널, VS Code, Cursor, Windsurf, JetBrains)을 한 창에서 실시간으로 보여줌. 승인 대기 중인 세션이 맨 위
- 승인 요청에 키 하나로 응답: `a` 허용, `A` 항상 허용, `d` 거부, Claude 의 선택형 질문은 `1`-`9`. 에디터 쪽 확인 창도 그대로 뜨고, 먼저 답한 쪽이 적용됨
- 각 단계의 명령과 출력, 코드 블록, 완료/실패 표시까지 Claude 패널처럼 표시
- 플레이어 4종: Windows 항상 위 창 / macOS·Linux 브라우저 앱 창 / 터미널 / 폰 (같은 Wi-Fi 에서 QR 코드, Android 앱)
- 끝났거나 내가 필요할 때 알림음 + 데스크톱 알림, ntfy 로 폰에 허용/거부 버튼 알림
- 위험한 명령 가드: `rm -rf`, `git push --force`, `git reset --hard`, `.env`·키 파일 수정 등은 auto 모드에서도 먼저 묻고 이유를 빨갛게 표시
- 작업 단위 되돌리기: git 프로젝트에서 메시지를 보낼 때마다 파일 상태를 `refs/mirror/snapshots` 에 저장 (HEAD·브랜치·스테이징은 건드리지 않음)
- `/usage` 와 같은 주간 사용량 바, 로컬에서 도는 음성 입력 (Parakeet / Whisper)

동작 방식: Claude Code 가 직접 쓰는 세션 기록 `~/.claude/projects/*/*.jsonl` 을 `fs.watch` 로 따라가고, 응답은 공식 `PermissionRequest` hook 으로 전달합니다. 플레이어가 꺼져 있으면 hook 은 아무것도 하지 않아 Claude Code 는 평소와 똑같이 동작합니다. npm 의존성 0개, Node.js 18 만 있으면 되고, 서버는 `127.0.0.1` 에서만 열리며 실행할 때마다 랜덤 키를 씁니다. 모든 데이터는 로컬에 남습니다.

설치: zip 을 풀고 `Install.cmd` (Windows) / `Install.command` (macOS) / `./install.sh` (Linux) 더블클릭. VS Code·Cursor 확장 ID `viswa-jagadeesan.claude-mini-player`, Claude Code 플러그인으로도 설치 가능.

아직 **베타** 이고, UI 는 현재 9개 언어(영어, 일본어, 중국어 등)를 지원하지만 한국어는 아직 없습니다. 한국어 번역 기여도 환영합니다. 개인 사용은 무료 (PolyForm Noncommercial 1.0.0, 소스 공개), Anthropic 과는 무관한 개인 프로젝트입니다.

---

## 디스콰이엇 메이커로그 (https://disquiet.io)

**제목:** Claude Code 세션 5개를 동시에 돌리다가 만든 "미니 플레이어" (베타)

**본문:**

AI 코딩 에이전트에게 일을 맡기고 다른 창에서 작업하는 게 일상이 됐는데, 세션이 늘어날수록 "승인 대기" 로 멈춘 걸 놓치는 일이 잦아졌습니다.

그래서 모든 Claude Code 세션의 상태를 작은 창 하나에 모으고, 그 자리에서 허용/거부를 누를 수 있게 만들었습니다. 자리를 비웠을 땐 폰에서도 답할 수 있습니다.

만들면서 신경 쓴 점:
- **아무것도 바꾸지 않기**: 플레이어를 끄면 Claude Code 는 원래와 똑같이 동작
- **전부 로컬**: 의존성 0개, 서버는 내 컴퓨터 안에서만
- **실수 방지**: 위험한 명령은 먼저 묻고, 작업 단위로 되돌릴 수 있게

아직 베타입니다. 써 보시고 피드백 주시면 큰 힘이 됩니다!

🔗 https://viswa-jagadeesan-personal.github.io/mirror-for-claude/
