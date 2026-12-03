<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Mirror for Claude 标志"></p>

<h1 align="center">Mirror for Claude <sup>Beta</sup></h1>

<p align="center">实时查看所有 Claude Code 会话，在小窗、终端或手机上批准命令、回答 Claude 的提问。零依赖，全部本地运行，个人使用免费。<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>网站</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>下载</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>参与贡献</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | 简体中文</p>

> 本文是英文 README 的翻译；如有出入，以英文版为准。

### 10 秒了解

> **别再 Alt+Tab 来回查看 Claude Code 了。** 五个会话在跑：一个在等你点“允许”，一个十分钟前就完成了，一个撞到了用量上限。Mirror for Claude 把它们全部放进一个小窗口（或你的手机），按一个键就能回答。

| 👀 所有会话实时显示 | ✅ `A` 允许，`D` 拒绝 | 📱 在手机上回答 | 🛡️ 危险操作提醒与撤销 | 💰 用量条与上限 |
|---|---|---|---|---|
| 按紧急程度排序，每一步都有命令和输出 | 编辑器和播放器，哪边先答算哪边 | Wi-Fi 扫二维码，或通知里的允许/拒绝按钮 | `rm -rf`、force-push、`.env` 标红；可把任务改动的文件恢复 | 每周上限、任务花费、5 小时窗口 |

它读取 Claude Code 自己写的会话记录，所以无论 Claude Code 在哪里运行都能跟上：终端、VS Code、Cursor、Windsurf、JetBrains 或其他编辑器。

> **Beta：** 作者每天都在用，并在 Windows、macOS、Linux 上测试过，但它还很年轻。遇到问题请在 [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues) 反馈。

支持 **Windows、macOS、Linux**，只需要 **Node.js 18 或更高版本**。

![Mirror for Claude 演示](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## 安装（双击即可）

1. [下载 mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) 并解压，或 `git clone`。
2. 双击对应系统的安装程序：

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

它会检查所需的东西（Node.js、Claude Code、编辑器），缺什么就提供“修复”，完成设置后打开最适合你电脑的播放器。不需要管理员权限。请不要移动这个文件夹（Claude Code 会用到它；移动后请重新运行安装程序）。卸载：`Uninstall.cmd`（Windows）、`Uninstall.command`（macOS）、`sh Uninstall.command`（Linux）。

- **Windows** 第一次可能问“是否运行此文件？”：选择 **运行**。
- **macOS** 如果提示“无法打开”：到 **系统设置 > 隐私与安全性** 点击 **仍要打开**。

手机：在播放器菜单里选择 **Phone**，扫描二维码。

编辑器扩展（状态栏上的 **Mirror** 按钮）可在 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) 和 [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player)（Cursor、Windsurf、VSCodium）安装。也可以作为 Claude Code 插件安装：

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

在终端中：

```sh
node setup.js            # 安装（node setup.js --check 只检查）
node setup.js --uninstall
```

安装程序会在 Claude Code 的 `settings.json` 中加入几个小 hook（保留你其他的设置和 hook，先做备份；JSON 损坏的设置文件不会被改动）。**播放器没打开时 hook 什么也不做**，所以不用它时 Claude Code 和以前完全一样。

## 打开播放器

| | 窗口播放器（任何系统） | Windows 窗口播放器 | 终端播放器 |
|---|---|---|---|
| 系统 | Windows、macOS、Linux | Windows 10 / 11 | Windows、macOS、Linux |
| 启动 | `node mirror_web.js` | VS Code 中的 **Mirror** 按钮 | `node mirror.js` |
| 外观 | 小型应用窗口（Chrome、Edge、Brave、Chromium） | 始终置顶的窗口 | 你的终端 |

## 功能

- **同时查看所有会话**，按紧急程度排序，带标签：Approval、Processing、Compacting、Done、Waiting、Idle。
- **允许 / 总是允许 / 拒绝**。编辑器或终端照常询问，先答的那边生效。
- **Claude 的提问**：多选题，也可以填写自己的答案（Other）。
- **完整对话**：你的消息、Claude 的回复（代码块带复制按钮）、每一步的命令和输出。
- **发送消息**：从播放器把文字发到 VS Code 里的 Claude。
- **提醒**：完成或需要你时，提示音 + 桌面通知；也可推送到 ntfy、Slack、Discord、Teams（支持免打扰时段）。
- **危险操作提醒** 和 **密钥泄露提醒**：即使在 auto 模式下也先问你，并标红写明原因。
- **撤销任务**：git 项目中每次发消息时把文件保存到 `refs/mirror/snapshots`（不动 HEAD、分支、暂存区和被忽略的文件）。
- **每周用量条**（与 `/usage` 显示的数字相同）、5 小时窗口、花费估算。
- **本地语音输入**（Parakeet / Whisper，不上传云端）。
- **界面 9 种语言**（English、Español、Português、Français、Deutsch、日本語、中文、हिन्दी、العربية）。你和 Claude 写的内容本身不会被翻译。

### 快捷键

窗口播放器：`a` 允许，`A` 总是允许，`d` 拒绝，`1`-`9` 选择答案，`Enter` 提交，`Esc` 取消提问，`n` 跟随最新会话，`l` 会话列表，`s` 声音，`t` 主题，`m` 单行模式。

## 隐私与安全

一切都留在你的电脑上。窗口播放器的服务只监听 `127.0.0.1`，每个请求都需要每次启动时随机生成的密钥，并拒绝来自其他网页的请求。只有你主动打开的功能才会把数据发出电脑：Wi-Fi 手机访问、提醒推送、每周用量条（请求 `api.anthropic.com`）。

## 许可证

个人使用、学习、研究和非营利组织可依据 [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) 免费使用（源码公开，但不是开源许可证）。出售或用于商业产品需要另行授权。名称、标志和视觉设计保留所有权利（见 [NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)）。

Mirror for Claude 是独立项目，并非由 Anthropic 制作或认可。
