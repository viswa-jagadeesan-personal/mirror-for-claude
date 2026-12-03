# 掘金文章草稿（zh-CN）

发帖说明（发布前删除）:
- 掘金禁止以推广为主要目的的内容；“工具介绍”属于技术文章，所以正文以原理和实现为主，产品介绍只放最后一节。
- 分类：开发工具（或 人工智能）；标签：Claude Code、AI编程、Node.js、VS Code、开发工具
- 不要在评论区发链接或广告；不写“开源”。
- 封面图：docs/marketing/square.png 或 docs/player-dark.png

---

**标题:** 同时跑 5 个 Claude Code 会话，怎么不错过它的“是否允许”？—— 用 hooks + JSONL 日志做一个实时看板

## 背景

Claude Code 很擅长自己干活，直到它停下来问你：“要执行这条命令吗？”。
如果你正好在另一个窗口，它就一直等着。会话一多，这种“无声的暂停”加起来非常浪费时间。

我想要的是：

1. 一眼看到所有会话的状态（工作中 / 等待批准 / 已完成 / 失败）
2. 在任何地方都能一键批准或拒绝，包括手机
3. 不改变 Claude Code 本身的行为：工具没开时一切照旧

下面讲实现思路，最后介绍我把它做成的工具（Beta）。

## 一、状态从哪里来：Claude Code 的会话记录

Claude Code 会把每个会话一行一个 JSON 写到：

```text
~/.claude/projects/<项目路径转换后的名字>/<会话ID>.jsonl
```

（设置了 `CLAUDE_CONFIG_DIR` 时在那个目录下）

几个经验：

- **只读文件末尾**。长会话的记录可能有几十 MB，每次全读会很卡。用 `fs.watch` 监听变化，只读新增的字节。
- **不认识的行直接跳过**。记录格式不是公开规范，跳过未知字段，Claude Code 升级时才不容易坏。
- 根据“最后一行是什么”“多久没有新行”来判断状态：工具调用还没有结果 = 工作中；最后是 Claude 的回复且一段时间无新行 = 完成 / 等待。

因为终端、VS Code、Cursor、JetBrains 里的 Claude Code 写的是同一种记录，所以这个方法不挑编辑器。

## 二、怎么回答：PermissionRequest hook

Claude Code 在向用户请求许可之前，会运行 `PermissionRequest` hook。hook 从 stdin 拿到请求（`tool_name`、`tool_input`、`session_id` 等），如果往 stdout 写一个 JSON，Claude Code 就用这个答案：

```json
{ "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": { "behavior": "allow" } } }
```

拒绝时 `behavior` 写 `deny`，可以带一个 `message` 说明原因。

我的做法：

1. hook 把请求写进本地的 bridge 文件夹
2. 看板（小窗 / 终端 / 浏览器 / 手机）读到请求，显示出来，用户按键后写回答案
3. hook 读到答案，输出给 Claude Code

关键细节：

- **没有看板在运行时，hook 什么都不输出、立刻退出**，Claude Code 就照常弹出确认。所以平时使用完全不受影响。
- hook 等待期间，编辑器里也照常显示确认框，**哪边先答算哪边**。
- hook 每次请求都会启动一个进程，所以不能引入重依赖，启动时间就是等待时间。整个项目我做成了零 npm 依赖，纯 Node.js 18。

Claude 的选择题（`AskUserQuestion`）同理：matcher 设为 `AskUserQuestion`，在 `updatedInput` 里带上答案返回。

## 三、手机端怎么做到不依赖云

- 本地起一个 HTTP 服务，只监听 `127.0.0.1`，每次启动随机密钥，拒绝其他网页发来的请求
- 想在手机上看：手动打开“Wi-Fi 手机”开关后，额外在局域网监听，用单独的密钥，扫二维码打开
- 也可以用 ntfy 推送，通知里直接带“允许 / 拒绝”按钮

## 四、成品：Mirror for Claude（Beta）

![Mirror for Claude](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

把上面这些做完整之后，就是 **Mirror for Claude**：

- 所有会话按紧急程度排序；`a` 允许、`A` 总是允许、`d` 拒绝、`1`-`9` 回答选择题
- Windows 置顶小窗、macOS / Linux 浏览器应用窗口、终端、手机（二维码、Android App）
- 危险命令提醒（`rm -rf`、`git push --force`、`.env` 等，auto 模式下也先问）、按任务撤销、周用量条（与 `/usage` 一致）
- 本地离线语音输入（Parakeet / Whisper 模型）
- 界面 9 种语言，含中文

安装：Node.js 18+，下载 zip 后双击 `Install.cmd` / `Install.command` / `./install.sh`。
VS Code / Cursor 扩展 ID：`viswa-jagadeesan.claude-mini-player`；也可作为 Claude Code 插件安装（命令见 GitHub 说明）。

- GitHub：https://github.com/viswa-jagadeesan-personal/mirror-for-claude
- 网站：https://viswa-jagadeesan-personal.github.io/mirror-for-claude/

目前是 **Beta**，欢迎在 GitHub Issues 反馈。个人使用免费（PolyForm Noncommercial 1.0.0，源码公开）；与 Anthropic 无关。
