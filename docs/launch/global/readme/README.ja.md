<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Mirror for Claude ロゴ"></p>

<h1 align="center">Mirror for Claude <sup>ベータ版</sup></h1>

<p align="center">Claude Code の全チャットをライブで表示し、小窓・ターミナル・スマホからコマンドの許可や質問への回答ができます。依存パッケージゼロ、すべてローカル、個人利用は無料。<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>サイト</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>ダウンロード</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>貢献する</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | 日本語</p>

> この文書は英語版 README の翻訳です。内容が食い違う場合は英語版が正です。

### 10 秒でわかる

> **Claude Code の様子を見に Alt+Tab するのはもうやめましょう。** 5 つのチャットが動いていて、1 つは「許可」待ち、1 つは 10 分前に完了、1 つは使用量の上限に到達。Mirror for Claude はそのすべてを小さなウィンドウ 1 つ（またはスマホ）に表示し、キー 1 つで答えられます。

| 👀 全チャットをライブ表示 | ✅ `A` で許可、`D` で拒否 | 📱 スマホから回答 | 🛡️ 危険コマンドのガードと取り消し | 💰 使用量バーと上限 |
|---|---|---|---|---|
| 緊急度順。各ステップのコマンドと出力つき | エディタとプレーヤー、先に答えた方が有効 | Wi-Fi の QR コード、または通知の許可/拒否ボタン | `rm -rf`、force-push、`.env` を赤で表示。タスクのファイルを元に戻せる | 週間上限、タスクのコスト、5 時間枠 |

Claude Code 自身の会話ログを読むので、ターミナル、VS Code、Cursor、Windsurf、JetBrains など、Claude Code がどこで動いていても追いかけます。

> **ベータ版:** 作者のマシンで毎日使い、Windows・macOS・Linux でテストしていますが、まだ若いツールです。おかしな動きは [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues) へ。

**Windows・macOS・Linux** で動作。必要なのは **Node.js 18 以上** だけです。

![Mirror for Claude の動作](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## セットアップ（ダブルクリック）

1. [mirror-for-claude.zip をダウンロード](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip)して展開（または `git clone`）。
2. お使いの OS のインストーラーをダブルクリック:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

必要なもの（Node.js、Claude Code、エディタ）を確認し、足りないものには「修正」を提案し、設定を済ませて最適なプレーヤーを開きます。管理者権限は不要です。フォルダは移動しないでください（Claude Code が使います。移動したらインストーラーを再実行）。アンインストールは `Uninstall.cmd`（Windows）、`Uninstall.command`（macOS）、`sh Uninstall.command`（Linux）。

- **Windows** で「このファイルを実行しますか？」と出たら **実行** を選択。
- **macOS** で「開けません」と出たら、**システム設定 > プライバシーとセキュリティ** の **このまま開く** をクリック。

スマホでは、プレーヤーのメニューから **Phone** を選んで QR コードを読み取ります。

エディタ用拡張機能（ステータスバーの **Mirror** ボタン）は [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) と [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player)（Cursor、Windsurf、VSCodium）にあります。Claude Code のプラグインとしても入れられます:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

ターミナルから:

```sh
node setup.js            # セットアップ（node setup.js --check は確認だけ）
node setup.js --uninstall
```

インストーラーは Claude Code の `settings.json` に小さな hooks を追加します（他の設定と hooks は残し、先にバックアップを保存。壊れた JSON には触れません）。**プレーヤーが開いていない間、hooks は何もしない** ので、使っていないときの Claude Code は今までどおりです。

## プレーヤーを開く

| | ウィンドウプレーヤー（全 OS） | Windows ウィンドウプレーヤー | ターミナルプレーヤー |
|---|---|---|---|
| 対応 | Windows、macOS、Linux | Windows 10 / 11 | Windows、macOS、Linux |
| 起動 | `node mirror_web.js` | VS Code の **Mirror** ボタン | `node mirror.js` |
| 見た目 | 小さなアプリ窓（Chrome、Edge、Brave、Chromium） | 常に最前面のウィンドウ | ターミナル |

## できること

- **全チャットを一度に**、緊急度順。Approval / Processing / Compacting / Done / Waiting / Idle のタグ付き。
- **許可 / 常に許可 / 拒否**。エディタやターミナルもいつもどおり聞いてきます。先に答えた方が有効。
- **Claude の質問** に、選択肢でも自由回答（Other）でも回答。
- **会話の表示**: メッセージ、Claude の返答（コードブロックとコピーボタン）、各ステップのコマンドと出力。
- **メッセージ送信**: プレーヤーから VS Code の Claude にテキストを送れます。
- **通知**: 完了時や呼ばれたときにチャイムとデスクトップ通知。ntfy、Slack、Discord、Teams にも（おやすみ時間あり）。
- **危険コマンドのガード** と **秘密情報アラーム**: auto モードでも先に確認し、理由を赤で表示。
- **タスクの取り消し**: git プロジェクトでは、メッセージを送るたびにファイルを `refs/mirror/snapshots` に保存（HEAD・ブランチ・ステージ・無視ファイルには触れません）。
- **週間使用量バー**（`/usage` と同じ数値）、5 時間枠、コスト見積もり。
- **ローカル音声入力**（Parakeet / Whisper、クラウドに送りません）。
- **9 言語の UI**（English、Español、Português、Français、Deutsch、日本語、中文、हिन्दी、العربية）。あなたと Claude の文章そのものは翻訳しません。

### キー

`a` 許可、`A` 常に許可、`d` 拒否、`1`-`9` 回答を選ぶ、`Enter` 送信、`Esc` 質問をキャンセル、`n` 最新のチャットを追う、`l` チャット一覧、`s` 音、`t` テーマ、`m` 1 行表示（ウィンドウプレーヤー）。

## プライバシーと安全

すべて自分の PC の中で完結します。ウィンドウプレーヤーのサーバーは `127.0.0.1` のみで待ち受け、起動ごとに変わるランダムなキーが必要で、他の Web ページからのリクエストは拒否します。PC の外に出るのは、自分でオンにしたものだけです（Wi-Fi でのスマホ連携、通知、使用量バーの取得 `api.anthropic.com`）。

## ライセンス

個人利用・学習・研究・非営利団体は [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) のもとで無料（ソース公開。オープンソースライセンスではありません）。販売や商用製品での利用には別途ライセンスが必要です。名前・ロゴ・デザインの権利は留保されています（[NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)）。

Mirror for Claude は独立したプロジェクトで、Anthropic が作成・承認したものではありません。
