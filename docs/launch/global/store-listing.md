# Store listing in other languages (VS Code Marketplace, Open VSX) + search words

## How it works (free)

VS Code shows an add-on's `displayName` and `description` in the user's display
language when `package.json` uses placeholders and the add-on ships
`package.nls.json` (English) plus `package.nls.<lang>.json` files. The Marketplace
search also indexes those words. Steps (owner, when ready, in `vscode_button/`):

1. In `package.json`: `"displayName": "%displayName%"`, `"description": "%description%"`
   (commands' `title` can use placeholders too).
2. `package.nls.json` with today's English text.
3. One `package.nls.<lang>.json` per language below (file names: `ja`, `zh-cn`,
   `zh-tw`, `ko`, `es`, `pt-br`, `de`, `fr`, `ru`, `hi`). VS Code matches its own
   locale ids, lower case.
4. Bump the version and publish to both stores. Test with "Configure Display Language".

Keep the English `keywords` list as it is (keywords are not localized) but
consider adding the non-English words from the last table (max 30 keywords on
the Marketplace; today's list has 29, so swap a few weak ones such as
`mini player`, `floating window`).

## package.nls.<lang>.json contents

```json
// package.nls.json
{
  "displayName": "Mirror for Claude Code: Live Chats, Alerts & Approvals (Beta)",
  "description": "Watch every Claude Code chat live in an always-on-top window, your browser or your phone. Allow or Deny commands, answer Claude's questions, get an alert when it finishes. Usage bar, danger guard, undo. One Mirror button."
}
```

```json
// package.nls.ja.json
{
  "displayName": "Mirror for Claude Code：全チャットをライブ表示・通知・許可 (ベータ版)",
  "description": "Claude Code の全チャットを最前面ウィンドウ・ブラウザ・スマホでライブ表示。コマンドの許可/拒否、Claude の質問への回答、完了時の通知。使用量バー、危険コマンドのガード、取り消し。Mirror ボタンひとつで。"
}
```

```json
// package.nls.zh-cn.json
{
  "displayName": "Mirror for Claude Code：实时查看会话、提醒与批准 (Beta)",
  "description": "在置顶小窗、浏览器或手机上实时查看所有 Claude Code 会话。允许或拒绝命令，回答 Claude 的提问，完成时提醒。用量条、危险命令提醒、撤销。一个 Mirror 按钮搞定。"
}
```

```json
// package.nls.zh-tw.json
{
  "displayName": "Mirror for Claude Code：即時查看對話、通知與核准 (Beta)",
  "description": "在置頂小視窗、瀏覽器或手機上即時查看所有 Claude Code 對話。允許或拒絕指令、回答 Claude 的提問、完成時通知。用量條、危險指令防護、復原。一個 Mirror 按鈕就好。"
}
```

```json
// package.nls.ko.json
{
  "displayName": "Mirror for Claude Code: 실시간 세션 보기, 알림, 승인 (베타)",
  "description": "모든 Claude Code 세션을 항상 위 창, 브라우저, 폰에서 실시간으로 확인하세요. 명령 허용/거부, Claude 질문에 답하기, 완료 알림. 사용량 바, 위험 명령 가드, 되돌리기. Mirror 버튼 하나로."
}
```

```json
// package.nls.es.json
{
  "displayName": "Mirror for Claude Code: chats en vivo, avisos y aprobaciones (beta)",
  "description": "Mira cada chat de Claude Code en vivo en una ventana siempre visible, tu navegador o tu móvil. Permite o deniega comandos, responde a las preguntas de Claude y recibe un aviso al terminar. Barra de uso, protección contra comandos peligrosos, deshacer. Un solo botón Mirror."
}
```

```json
// package.nls.pt-br.json
{
  "displayName": "Mirror for Claude Code: chats ao vivo, alertas e aprovações (beta)",
  "description": "Veja cada chat do Claude Code ao vivo numa janela sempre por cima, no navegador ou no celular. Permita ou negue comandos, responda às perguntas do Claude e receba um alerta quando terminar. Barra de uso, proteção contra comandos perigosos, desfazer. Um só botão Mirror."
}
```

```json
// package.nls.de.json
{
  "displayName": "Mirror for Claude Code: Chats live, Hinweise und Freigaben (Beta)",
  "description": "Alle Claude-Code-Chats live in einem Fenster im Vordergrund, im Browser oder auf dem Handy. Befehle erlauben oder ablehnen, Claudes Fragen beantworten, Hinweis bei Fertigstellung. Nutzungsbalken, Schutz vor gefährlichen Befehlen, Rückgängig. Ein Mirror-Knopf."
}
```

```json
// package.nls.fr.json
{
  "displayName": "Mirror for Claude Code : chats en direct, alertes et validations (bêta)",
  "description": "Suivez chaque chat Claude Code en direct dans une fenêtre toujours au premier plan, votre navigateur ou votre téléphone. Autorisez ou refusez les commandes, répondez aux questions de Claude, soyez alerté à la fin. Barre d'utilisation, garde contre les commandes dangereuses, annulation. Un seul bouton Mirror."
}
```

```json
// package.nls.ru.json
{
  "displayName": "Mirror for Claude Code: чаты вживую, уведомления и разрешения (бета)",
  "description": "Все чаты Claude Code вживую в окне поверх всех, в браузере или на телефоне. Разрешайте и запрещайте команды, отвечайте на вопросы Claude, получайте уведомление по завершении. Полоса лимита, защита от опасных команд, откат. Одна кнопка Mirror."
}
```

```json
// package.nls.hi.json
{
  "displayName": "Mirror for Claude Code: लाइव चैट, अलर्ट और अनुमतियाँ (बीटा)",
  "description": "हर Claude Code चैट को हमेशा-ऊपर विंडो, ब्राउज़र या फ़ोन पर लाइव देखें। कमांड को Allow या Deny करें, Claude के सवालों का जवाब दें, काम पूरा होने पर अलर्ट पाएँ। उपयोग बार, ख़तरनाक कमांड से सुरक्षा, Undo। एक Mirror बटन।"
}
```

Note: the Windows UI has no Korean or Russian translation yet; the listing for
those two languages does not claim one.

## Search words per language

What people type when looking for this kind of tool. Use them in: page titles
and `<meta name="description">` of translated site pages, GitHub topics (English
only, see below), Zenn topics / Qiita tags / Juejin tags, and post titles.

| Language | Words |
|---|---|
| ja | Claude Code 通知, Claude Code 許可 スマホ, Claude Code 複数セッション, Claude Code 承認 自動, Claude Code hooks, Claude Code 使用量 確認 |
| zh-CN | Claude Code 通知, Claude Code 手机 批准, Claude Code 多会话, Claude Code 权限 确认, Claude Code hooks, Claude Code 用量 |
| zh-TW | Claude Code 通知, Claude Code 手機 核准, Claude Code 多個對話, Claude Code 權限 |
| ko | 클로드 코드 알림, Claude Code 승인 폰, Claude Code 여러 세션, Claude Code 권한, Claude Code hooks, Claude Code 사용량 |
| es | Claude Code notificaciones, aprobar Claude Code desde el móvil, varias sesiones Claude Code, permisos Claude Code |
| pt-BR | Claude Code notificação, aprovar Claude Code pelo celular, várias sessões Claude Code, permissões Claude Code |
| de | Claude Code Benachrichtigung, Claude Code vom Handy freigeben, mehrere Claude-Code-Sitzungen, Claude Code Berechtigungen |
| fr | Claude Code notification, valider Claude Code depuis le téléphone, plusieurs sessions Claude Code, permissions Claude Code |
| ru | Claude Code уведомления, Claude Code разрешения с телефона, несколько сессий Claude Code, Claude Code hooks |
| hi | Claude Code notification (English words are what Indian developers search; Hindi only for the social post) |

Suggested non-English Marketplace keywords (if swapping some in): `クロードコード`,
`通知`, `手机`, `알림`, `notificaciones`, `benachrichtigung`.

GitHub topics stay English (GitHub topics only allow lower-case a-z, 0-9 and
hyphens), e.g. `claude-code`, `claude-code-hooks`, `claude-code-notifications`,
`ai-coding-agent`, `vscode-extension`.
