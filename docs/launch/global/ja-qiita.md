<!--
Qiita 投稿メモ（公開前に削除）
- タイトル: Claude Code の許可リクエストに「エディタの外」から答える：PermissionRequest hook と JSONL ログの使い方
- タグ（最大5）: ClaudeCode, Claude, hooks, Node.js, 個人開発
- Qiita ガイドライン: 「宣伝・販売が主目的」は不可。自作物の技術解説は可。
  → 本文の 8 割を仕組みの解説にし、ツール紹介は最後の 1 節だけ。
- Zenn の記事とは切り口を変えている（こちらは最小実装つきの技術記事）。同じ文章の使い回しはしない。
-->

# Claude Code の許可リクエストに「エディタの外」から答える：PermissionRequest hook と JSONL ログの使い方

Claude Code を複数並べて走らせていると、どれかが「このコマンドを実行しますか？」で止まっていることに気づかない、ということがよくあります。

この記事では、Claude Code の公式機能だけで

1. すべてのセッションの状態を外から読む（会話ログ JSONL）
2. 許可リクエストに外部プログラムから答える（`PermissionRequest` hook）

方法を、最小限のコードで説明します。最後に、これを実用レベルにまとめた自作ツール（ベータ版）を少しだけ紹介します。

## 環境

- Claude Code（CLI / VS Code 拡張 どちらでも）
- Node.js 18 以上（依存パッケージなし）

## 1. セッションの状態は JSONL ログにある

Claude Code は各セッションを次の場所に 1 行 1 JSON で記録しています。

```text
~/.claude/projects/<プロジェクトのパスを変換した名前>/<セッションID>.jsonl
```

（`CLAUDE_CONFIG_DIR` を設定している場合はそちらのフォルダ）

ファイル全体を毎回読むと、長いセッションでは数十 MB になって重くなります。**末尾だけ** を読むのがコツです。

```js
// tail.js : 最新のセッションの最後の数行を表示する（依存なし）
const fs = require('fs');
const path = require('path');
const os = require('os');

const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const files = fs.readdirSync(root).flatMap((d) => {
  const dir = path.join(root, d);
  try { return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)); }
  catch { return []; }
});
const newest = files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];

// 末尾 64KB だけ読む
const size = fs.statSync(newest).size;
const fd = fs.openSync(newest, 'r');
const len = Math.min(size, 64 * 1024);
const buf = Buffer.alloc(len);
fs.readSync(fd, buf, 0, len, size - len);
fs.closeSync(fd);

const lines = buf.toString('utf8').split('\n').slice(1).filter(Boolean); // 先頭は途中の行なので捨てる
for (const l of lines.slice(-5)) {
  try { const e = JSON.parse(l); console.log(e.type, e.timestamp || ''); } catch {}
}
```

あとは `fs.watch` で変更を監視して増えた分だけ読めば、「最後の行がいつ書かれたか」「最後がツール呼び出しか返答か」から、作業中 / 完了 / 待機中 を判定できます。ログの形式は公開仕様ではないので、読む側は **知らない行は無視する** 作りにしておくと、Claude Code の更新で壊れにくくなります。

## 2. 許可リクエストには PermissionRequest hook で答える

Claude Code は、ツールの実行許可をユーザーに求める前に `PermissionRequest` hook を実行します。hook は標準入力でリクエスト（`tool_name`、`tool_input`、`session_id` など）を受け取り、標準出力に JSON を書けば、その答えが使われます。

`~/.claude/settings.json`:

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "matcher": "*",
        "hooks": [{ "type": "command", "command": "node /path/to/my_hook.js", "timeout": 3600 }]
      }
    ]
  }
}
```

hook 側の最小例（ファイルで答えを待つ）:

```js
// my_hook.js : 許可リクエストを bridge/ に書き、答えのファイルを待つ
const fs = require('fs');
const path = require('path');

const bridge = path.join(__dirname, 'bridge');
let input = '';
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  const req = JSON.parse(input);
  // 見ている人がいなければ何もしない → Claude Code は普段どおりに聞く
  if (!fs.existsSync(path.join(bridge, 'viewer_alive.txt'))) return;

  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify(req));
  const answerFile = path.join(bridge, 'answer.json');
  const timer = setInterval(() => {
    if (!fs.existsSync(answerFile)) return;
    const { action } = JSON.parse(fs.readFileSync(answerFile, 'utf8'));
    fs.unlinkSync(answerFile);
    clearInterval(timer);
    const decision = action === 'allow'
      ? { behavior: 'allow' }
      : { behavior: 'deny', message: 'Denied from the viewer' };
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }));
  }, 100);
});
```

ポイント:

- **何も出力せずに終われば、Claude Code は通常どおりユーザーに確認する**。だから「ビューアーが開いていないときは素通り」にしておけば、普段の使い心地は変わりません。
- hook が待っている間もエディタ側には確認が表示されます。エディタで先に答えれば、それが使われます。
- hook はリクエストのたびに起動するので、重い依存を読み込まないこと（起動時間がそのまま待ち時間になります）。
- 上の例はわかりやすさ優先で、複数リクエストの同時発生や後片付けは省いています。実用にはリクエストごとの ID とタイムアウトが必要です。

Claude からの選択式の質問（`AskUserQuestion`）も、matcher を `AskUserQuestion` にした `PermissionRequest` hook で、`updatedInput` に答えを入れて返せます。

## 3. 実用版：Mirror for Claude（ベータ版）

上の 2 つを、複数セッション・複数の画面・スマホで使えるようにまとめたのが、自作の **Mirror for Claude** です。

![Mirror for Claude](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

- 全チャットを緊急度順に一覧（許可待ちが一番上）、各ステップのコマンドと出力も表示
- `a` 許可 / `A` 常に許可 / `d` 拒否 / `1`〜`9` 質問に回答
- Windows の最前面ウィンドウ、macOS・Linux のブラウザウィンドウ、ターミナル、スマホ（Wi-Fi の QR コード、Android アプリ）
- 危険なコマンド（`rm -rf`、`git push --force` など）は auto モードでも先に確認、タスク単位の取り消し、`/usage` と同じ週間使用量バー
- 依存パッケージ 0、すべてローカル、UI は日本語を含む 9 言語

導入は zip を展開して `Install.cmd` / `Install.command` / `./install.sh` をダブルクリック。VS Code・Cursor 向け拡張（ID `viswa-jagadeesan.claude-mini-player`）や Claude Code プラグインとしても入れられます。

- GitHub: https://github.com/viswa-jagadeesan-personal/mirror-for-claude
- サイト: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/

**ベータ版** です。不具合や日本語訳の改善点があれば Issues へお願いします。個人利用は無料（PolyForm Noncommercial 1.0.0 のソース公開ライセンス）。Anthropic 公式のツールではありません。

## 参考

- Claude Code hooks（公式ドキュメント）: https://code.claude.com/docs/ja/hooks
