<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Mirror for Claude 標誌"></p>

<h1 align="center">Mirror for Claude <sup>Beta</sup></h1>

<p align="center">即時查看所有 Claude Code 對話，在小視窗、終端機或手機上核准指令、回答 Claude 的提問。零相依套件，全部在本機執行，個人使用免費。<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>網站</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>下載</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>參與貢獻</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | 繁體中文</p>

> 本文為英文 README 的翻譯；若有出入，以英文版為準。介面語言目前提供簡體中文，尚無繁體中文。

### 10 秒了解

> **別再 Alt+Tab 來回查看 Claude Code 了。** 五個對話在跑：一個在等你按「允許」，一個十分鐘前就完成了，一個碰到用量上限。Mirror for Claude 把它們全部放進一個小視窗（或你的手機），按一個鍵就能回答。

| 👀 所有對話即時顯示 | ✅ `A` 允許，`D` 拒絕 | 📱 用手機回答 | 🛡️ 危險指令防護與復原 | 💰 用量條與上限 |
|---|---|---|---|---|
| 依緊急程度排序，每一步都有指令與輸出 | 編輯器和播放器，先回答的那邊生效 | Wi-Fi 掃 QR code，或通知裡的允許/拒絕按鈕 | `rm -rf`、force-push、`.env` 以紅色標示；可把任務改動的檔案還原 | 每週上限、任務花費、5 小時區間 |

它讀取 Claude Code 自己寫的對話紀錄，所以不論 Claude Code 在哪裡執行都能跟上：終端機、VS Code、Cursor、Windsurf、JetBrains 或其他編輯器。

> **Beta：** 作者每天都在使用，並在 Windows、macOS、Linux 上測試過，但它還很新。遇到問題請到 [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues) 回報。

支援 **Windows、macOS、Linux**，只需要 **Node.js 18 以上**。

![Mirror for Claude 示範](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## 安裝（點兩下即可）

1. [下載 mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) 並解壓縮，或 `git clone`。
2. 點兩下對應系統的安裝程式：

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

它會檢查需要的東西（Node.js、Claude Code、編輯器），缺少的會提供「修正」，設定完成後開啟最適合你電腦的播放器。不需要系統管理員權限。請勿移動這個資料夾（Claude Code 會用到；移動後請重新執行安裝程式）。移除：`Uninstall.cmd`（Windows）、`Uninstall.command`（macOS）、`sh Uninstall.command`（Linux）。

編輯器擴充功能（狀態列上的 **Mirror** 按鈕）可從 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) 和 [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player)（Cursor、Windsurf、VSCodium）安裝，也能以 Claude Code 外掛安裝：

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

安裝程式會在 Claude Code 的 `settings.json` 加入幾個小 hook（保留你其他的設定與 hook，並先備份）。**播放器沒開時 hook 什麼都不做**，所以不用它時 Claude Code 和以前完全一樣。

## 開啟播放器

| | 視窗播放器（任何系統） | Windows 視窗播放器 | 終端機播放器 |
|---|---|---|---|
| 系統 | Windows、macOS、Linux | Windows 10 / 11 | Windows、macOS、Linux |
| 啟動 | `node mirror_web.js` | VS Code 中的 **Mirror** 按鈕 | `node mirror.js` |

## 功能

- **同時查看所有對話**，依緊急程度排序，附標籤：Approval、Processing、Compacting、Done、Waiting、Idle。
- **允許 / 一律允許 / 拒絕**；Claude 的提問（選擇題或自填答案）。
- **完整對話**：訊息、Claude 的回覆（程式碼區塊附複製按鈕）、每一步的指令與輸出。
- **通知**：完成或需要你時，提示音 + 桌面通知；也可推送到 ntfy、Slack、Discord、Teams（支援勿擾時段）。
- **危險指令防護** 與 **機密外洩提醒**：即使在 auto 模式下也會先問你。
- **復原任務**：git 專案中每次送出訊息時把檔案存到 `refs/mirror/snapshots`（不動 HEAD、分支、暫存區）。
- **每週用量條**（與 `/usage` 相同的數字）、5 小時區間、花費估算。
- **本機語音輸入**（Parakeet / Whisper，不上傳雲端）。

## 隱私與安全

一切都留在你的電腦上。伺服器只監聽 `127.0.0.1`，每次啟動使用隨機金鑰，並拒絕來自其他網頁的請求。只有你自己開啟的功能（Wi-Fi 手機連線、通知、用量條）才會把資料送出電腦。

## 授權

個人使用、學習、研究與非營利組織可依 [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) 免費使用（原始碼公開，但不是開源授權）。販售或用於商業產品需另行取得授權。

Mirror for Claude 是獨立專案，並非由 Anthropic 製作或認可。
