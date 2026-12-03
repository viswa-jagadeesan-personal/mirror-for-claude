<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Mirror for Claude 로고"></p>

<h1 align="center">Mirror for Claude <sup>베타</sup></h1>

<p align="center">모든 Claude Code 세션을 실시간으로 보고, 작은 창·터미널·폰에서 명령을 승인하거나 Claude 의 질문에 답하세요. 의존성 0개, 전부 로컬, 개인 사용 무료.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>웹사이트</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>다운로드</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>기여하기</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | 한국어</p>

> 이 문서는 영어 README 의 번역입니다. 내용이 다르면 영어판이 기준입니다. 앱 화면은 아직 한국어를 지원하지 않습니다 (영어, 일본어, 중국어 등 9개 언어). 한국어 번역 기여를 환영합니다.

### 10초 요약

> **Claude Code 를 확인하려고 Alt+Tab 하지 마세요.** 세션 다섯 개가 돌고 있고, 하나는 *허용* 을 기다리고, 하나는 10분 전에 끝났고, 하나는 사용량 한도에 걸렸습니다. Mirror for Claude 는 이 모두를 작은 창 하나(또는 폰)에 보여 주고, 키 하나로 답할 수 있게 해 줍니다.

| 👀 모든 세션 실시간 | ✅ `A` 허용, `D` 거부 | 📱 폰에서 응답 | 🛡️ 위험 명령 가드와 되돌리기 | 💰 사용량 바와 한도 |
|---|---|---|---|---|
| 급한 순서대로, 단계마다 명령과 출력 | 에디터와 플레이어 중 먼저 답한 쪽이 적용 | Wi-Fi QR 코드, 또는 알림의 허용/거부 버튼 | `rm -rf`, force-push, `.env` 를 빨갛게 표시, 작업한 파일을 되돌리기 | 주간 한도, 작업 비용, 5시간 구간 |

Claude Code 가 직접 남기는 대화 기록을 읽기 때문에 터미널, VS Code, Cursor, Windsurf, JetBrains 등 어디서 돌든 따라갑니다.

> **베타:** 작성자가 매일 쓰고 Windows·macOS·Linux 에서 테스트했지만 아직 초기 단계입니다. 이상한 점은 [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues) 에 남겨 주세요.

**Windows, macOS, Linux** 에서 동작하며 **Node.js 18 이상** 만 있으면 됩니다.

![Mirror for Claude 동작 화면](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## 설치 (더블클릭)

1. [mirror-for-claude.zip 다운로드](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) 후 압축 해제 (또는 `git clone`).
2. 운영체제에 맞는 설치 파일을 더블클릭:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

필요한 것(Node.js, Claude Code, 에디터)을 확인하고, 없는 것은 "고치기" 를 제안하고, 설정을 마친 뒤 컴퓨터에 가장 잘 맞는 플레이어를 엽니다. 관리자 권한은 필요 없습니다. 폴더는 옮기지 마세요 (Claude Code 가 사용합니다. 옮겼다면 설치 파일을 다시 실행). 제거: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS), `sh Uninstall.command` (Linux).

- **Windows** 에서 "이 파일을 실행하시겠습니까?" 가 나오면 **실행**.
- **macOS** 에서 "열 수 없습니다" 가 나오면 **시스템 설정 > 개인정보 보호 및 보안** 에서 **그래도 열기**.

폰: 플레이어 메뉴에서 **Phone** 을 고르고 QR 코드를 스캔하세요.

에디터 확장 (상태 표시줄의 **Mirror** 버튼) 은 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) 와 [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium) 에 있습니다. Claude Code 플러그인으로도 설치할 수 있습니다:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

설치 프로그램은 Claude Code 의 `settings.json` 에 작은 hook 몇 개를 추가합니다 (다른 설정과 hook 은 그대로 두고 먼저 백업). **플레이어가 꺼져 있으면 hook 은 아무것도 하지 않으므로**, 쓰지 않을 때 Claude Code 는 예전과 똑같습니다.

## 플레이어 열기

| | 창 플레이어 (모든 OS) | Windows 창 플레이어 | 터미널 플레이어 |
|---|---|---|---|
| 지원 | Windows, macOS, Linux | Windows 10 / 11 | Windows, macOS, Linux |
| 실행 | `node mirror_web.js` | VS Code 의 **Mirror** 버튼 | `node mirror.js` |
| 모습 | 작은 앱 창 (Chrome, Edge, Brave, Chromium) | 항상 위에 있는 창 | 터미널 |

## 기능

- **모든 세션을 한 번에**, 급한 순서로, 태그 표시: Approval, Processing, Compacting, Done, Waiting, Idle.
- **허용 / 항상 허용 / 거부**. 에디터나 터미널도 평소처럼 묻고, 먼저 답한 쪽이 적용됩니다.
- **Claude 의 질문**: 선택지 또는 직접 입력 (Other).
- **대화 전체**: 메시지, Claude 의 답변 (코드 블록과 복사 버튼), 단계별 명령과 출력.
- **알림**: 끝났거나 내가 필요할 때 알림음과 데스크톱 알림. ntfy, Slack, Discord, Teams 로도 (방해 금지 시간 지원).
- **위험 명령 가드** 와 **비밀 정보 경보**: auto 모드에서도 먼저 묻고 이유를 빨갛게 표시.
- **작업 되돌리기**: git 프로젝트에서는 메시지를 보낼 때마다 파일을 `refs/mirror/snapshots` 에 저장 (HEAD, 브랜치, 스테이징, 무시된 파일은 건드리지 않음).
- **주간 사용량 바** (`/usage` 와 같은 숫자), 5시간 구간, 비용 추정.
- **로컬 음성 입력** (Parakeet / Whisper, 클라우드로 보내지 않음).

### 단축키

창 플레이어: `a` 허용, `A` 항상 허용, `d` 거부, `1`-`9` 답 선택, `Enter` 제출, `Esc` 질문 취소, `n` 최신 세션 따라가기, `l` 세션 목록, `s` 소리, `t` 테마, `m` 한 줄 보기.

## 개인정보와 안전

모든 것이 내 컴퓨터 안에 남습니다. 창 플레이어의 서버는 `127.0.0.1` 에서만 열리고, 모든 요청에 실행할 때마다 바뀌는 랜덤 키가 필요하며, 다른 웹 페이지의 요청은 거부합니다. 직접 켠 기능 (Wi-Fi 폰 연결, 알림, 사용량 바 `api.anthropic.com` 조회) 만 컴퓨터 밖으로 나갑니다.

## 라이선스

개인 사용, 학습, 연구, 비영리 단체는 [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) 에 따라 무료입니다 (소스 공개, 오픈소스 라이선스는 아님). 판매나 상용 제품에 쓰려면 별도 라이선스가 필요합니다. 이름, 로고, 디자인의 권리는 보유합니다 ([NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)).

Mirror for Claude 는 독립 프로젝트이며 Anthropic 이 만들거나 보증한 것이 아닙니다.
