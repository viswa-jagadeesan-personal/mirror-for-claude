# V2EX 分享创造（/go/create）帖子草稿（zh-CN）

注意（发帖前删除）:
- V2EX 要求不要发 AI 生成的内容：请用自己的话把下面的草稿改写一遍，回复也亲自写。
- 只发 /go/create 一次；不要在其他节点重复发，不要在别人的帖子里打广告。
- 不要提任何关于账号、地区、代理的话题，只谈工具本身。
- 不要写“开源”：许可证是 PolyForm Noncommercial（源码公开，个人免费）。

---

**标题:** 做了个 Claude Code 的“小窗播放器”：所有会话实时状态一眼看完，许可请求一键 Allow / Deny，也能在手机上点（Beta）

**正文:**

平时会同时开好几个 Claude Code 会话（终端、VS Code、Cursor 都有），经常遇到：

- 某个会话停在“是否允许执行这条命令？”已经十分钟了，我在别的窗口完全不知道
- 某个早就跑完了
- 某个撞到用量上限停了

来回切窗口看太累，于是写了 **Mirror for Claude**（目前是 Beta）。

**它做什么**

- 所有 Claude Code 会话放在一个小窗里，按紧急程度排序（等你批准的排最前面）
- 许可请求直接在小窗里回答：`a` 允许，`A` 总是允许，`d` 拒绝；Claude 的选择题按 `1`-`9`
- 编辑器那边照常也会问，哪边先答算哪边
- 能看到每一步的命令和输出、代码块，完成/失败都有标记
- 四种“播放器”：Windows 置顶小窗 / macOS、Linux 的浏览器应用窗口 / 终端 / 手机（同一 Wi-Fi 扫二维码，或 Android App）
- 完成或需要你操作时：提示音 + 桌面通知
- 危险操作提醒：`rm -rf`、`git push --force`、`git reset --hard`、动 `.env` 和密钥等，即使在 auto 模式下也会先问你，并标红写明原因
- 撤销：git 项目里每次发消息前把文件状态存到 `refs/mirror/snapshots`（不动 HEAD、分支、暂存区），可以按任务恢复
- 周用量条：和 `/usage` 看到的一样
- 界面支持 9 种语言，包括中文

**原理（简单说）**

- 状态来自 Claude Code 自己写的会话记录 `~/.claude/projects/*/*.jsonl`，用 `fs.watch` 只读新增的行
- 回答许可用的是官方的 `PermissionRequest` hook：hook 把请求写到本地一个 bridge 文件夹，等播放器写回答案再返回给 Claude Code。播放器没开的时候 hook 什么都不做，Claude Code 跟原来完全一样
- 零 npm 依赖，纯 Node.js 18；服务只监听 `127.0.0.1`，每次启动随机密钥，全部在本机

**安装**

需要 Node.js 18+。下载 zip 解压后双击 `Install.cmd`（Windows）/ `Install.command`（macOS）/ `./install.sh`（Linux）。
VS Code / Cursor 扩展 ID：`viswa-jagadeesan.claude-mini-player`（Open VSX 同 ID）。
也可以作为 Claude Code 插件安装：

```
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

GitHub: https://github.com/viswa-jagadeesan-personal/mirror-for-claude
网站: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/

个人使用、学习、研究免费（PolyForm Noncommercial 1.0.0，源码公开）。个人项目，和 Anthropic 无关。
还是 Beta，欢迎提 bug 和建议，中文翻译不地道的地方也请指出 🙏
