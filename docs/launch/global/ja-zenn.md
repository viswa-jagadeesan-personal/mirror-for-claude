---
title: "Claude Codeの「許可しますか？」を見逃さない：全セッションを小窓とスマホで見守るツールを作った（ベータ版）"
emoji: "🪞"
type: "tech" # tech: 技術記事 / idea: アイデア
topics: ["claudecode", "claude", "vscode", "個人開発", "nodejs"]
published: false
---

<!-- 投稿メモ（公開前に削除）
- Zenn のガイドライン: 宣伝が主目的の記事は避け、宣伝は末尾の固定メッセージ程度に。
  この記事は「hooks と会話ログでセッションを見守る仕組み」の解説が主、製品紹介は最後。
- 画像は GitHub 上の docs/player-demo.gif などを貼る（下の URL のまま使える）。
- 「オープンソース」とは書かない（PolyForm Noncommercial のソース公開ライセンス）。
-->

## この記事でわかること

- Claude Code を複数セッションで回しているときに「許可待ち」で止まっているのを見逃す問題
- Claude Code の **hooks**（`PermissionRequest`）と **会話ログ（JSONL）** を使って、エディタの外から状態を見て、許可・拒否に答える仕組み
- それをまとめた個人開発ツール **Mirror for Claude（ベータ版）** の紹介

対象読者: Claude Code をターミナル / VS Code / Cursor などで日常的に使っていて、複数のチャットを並行して走らせている人。

## 困っていたこと

Claude Code に大きめのタスクを任せて、別のウィンドウで作業する。戻ってくると、

- 10 分前から「このコマンドを実行してもいいですか？」で止まっていた
- 別のチャットはとっくに終わっていた
- 3 つ目のチャットは使用量の上限に達して止まっていた

ということがよくありました。チャットが増えるほど、各ウィンドウを Alt+Tab で見て回る時間が増えます。

欲しかったのは次の 3 つです。

1. すべてのチャットの状態（作業中 / 許可待ち / 完了 / 失敗）を **1 か所で** 見たい
2. 許可待ちには、**どこからでも** キー 1 つで答えたい（席を外しているならスマホから）
3. Claude Code の動きは **何も変えたくない**（ツールを閉じていれば元どおり）

## 仕組み：ログを読む + hooks で答える

### 1. 状態は Claude Code 自身の会話ログから読む

Claude Code はチャットの内容を `~/.claude/projects/<プロジェクト>/<セッション>.jsonl` に 1 行ずつ書き出しています。ここを `fs.watch` で追いかけ、新しく増えた行だけを読めば、

- ユーザーのメッセージ、Claude の返答
- 実行したツール（Bash、Read、Edit …）とその結果
- 最後の行がいつ書かれたか

がわかるので、チャットごとに「作業中」「完了」「待機中」といった状態を決められます。ターミナルでも VS Code でも Cursor でも JetBrains でも、Claude Code が書くログは同じなので、エディタを問わず追えます。

### 2. 許可には `PermissionRequest` hook で答える

Claude Code は許可を求める前に `PermissionRequest` hook を実行します。hook は

1. リクエスト内容を小さな「ブリッジ」フォルダに書く
2. プレーヤー（小窓・ターミナル・ブラウザ・スマホ）の答えを待つ
3. 答えを Claude Code に返す

という流れです。エディタ側でも普段どおり確認が出るので、**先に答えた方が有効** になります。プレーヤーが開いていないときは hook は何もせず、Claude Code はいつもどおり聞いてきます。

`AskUserQuestion`（Claude からの選択式の質問）も同じ仕組みで、プレーヤーから答えられます。

### 3. 依存パッケージはゼロ

hook は Claude Code が許可を求めるたびに起動するので、起動が遅いと体感に響きます。そのため npm の依存は使わず、すべて素の Node.js 18 で書いています（QR コードや zip の生成も自前）。

## 作ったもの：Mirror for Claude（ベータ版）

![Mirror for Claude の動作](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

上の仕組みをまとめたのが **Mirror for Claude** です。

- **全チャットを一覧**: 緊急度の高い順（許可待ちが一番上）。Approval / Processing / Compacting / Done / Waiting / Idle のタグ付き
- **キー 1 つで回答**: `a` 許可、`A` 常に許可、`d` 拒否、`1`〜`9` で質問の選択肢
- **会話もそのまま見える**: 各ステップのコマンドと出力、コードブロック、完了・失敗の印
- **プレーヤーは 4 種類**: Windows の最前面ウィンドウ / macOS・Linux のアプリ風ブラウザウィンドウ / ターミナル / スマホ（Wi-Fi で QR コード、Android アプリ）
- **完了・許可待ちの通知**: チャイムとデスクトップ通知。ntfy を使えばスマホに「許可 / 拒否」ボタン付きで届く
- **危険コマンドのガード**: `rm -rf`、`git push --force`、`git reset --hard`、`.env` や鍵への操作などは、auto モードでも先に確認し、理由付きで赤く表示
- **元に戻す**: git プロジェクトでは、メッセージを送るたびにファイルの状態を `refs/mirror/snapshots` に保存（HEAD・ブランチ・ステージは触らない）。タスク単位で戻せる
- **使用量バー**: `/usage` と同じ 7 日間の使用率を上部に表示
- **音声入力**: ローカルで動く音声認識モデル（Parakeet / Whisper）。クラウドには送らない
- **日本語 UI 対応**: 英語・日本語を含む 9 言語。あなたと Claude の文章そのものは翻訳しません

### プライバシー

すべて自分の PC の中で完結します。ブラウザ版のサーバーは `127.0.0.1` のみで待ち受け、起動ごとに変わるランダムなキーが必要です。外に出るのは、自分でオンにした機能（スマホ連携、通知、使用量バーの取得）だけです。

## 導入

Node.js 18 以上が必要です。

1. [zip をダウンロード](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip)して展開（または `git clone`）
2. インストーラーをダブルクリック: Windows は `Install.cmd`、macOS は `Install.command`、Linux は `./install.sh`

インストーラーは Claude Code の `settings.json` に小さな hooks を追加します（既存の設定と hooks は残し、先にバックアップを取ります）。外すときは `Uninstall.cmd` などで元に戻せます。

VS Code / Cursor / Windsurf なら、マーケットプレイスの拡張機能（ID: `viswa-jagadeesan.claude-mini-player`、Open VSX も同じ ID）からステータスバーの **Mirror** ボタンで開けます。Claude Code のプラグインとしても入れられます。

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

状態の確認は `node install.js --check`（何も変更せず、問題があれば直し方を表示）。

## おわりに

まだ **ベータ版** です。毎日自分で使っていて、Windows・macOS・Linux でテストしていますが、環境によっておかしな動きがあれば GitHub の Issues で教えてください。日本語訳の改善も歓迎です。

- GitHub: https://github.com/viswa-jagadeesan-personal/mirror-for-claude
- サイト: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/

個人利用・学習・研究・非営利は無料です（PolyForm Noncommercial 1.0.0、ソース公開）。Anthropic とは関係のない個人のプロジェクトです。
