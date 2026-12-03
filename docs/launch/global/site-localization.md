# Website in other languages (GitHub Pages, no build step)

Today `docs/index.html` is English only (`<html lang="en">`, no `hreflang`).

## Plan (free, an hour per language)

1. Copy `docs/index.html` to `docs/<lang>/index.html` for `ja`, `zh-CN`, `ko`,
   `es`, `pt-BR`, `de`, `fr` (later `zh-TW`, `ru`, `hi`). Fix relative paths
   (`assets/...` becomes `../assets/...`) and set `<html lang="<lang>">`.
2. Translate only the hero, the feature cards, the install steps and the footer
   (texts below for the hero). Keep screenshots, links and the download button.
3. In the `<head>` of **every** version (English included), the same block:

```html
<link rel="alternate" hreflang="en" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/">
<link rel="alternate" hreflang="ja" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/ja/">
<link rel="alternate" hreflang="zh-Hans" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/zh-CN/">
<link rel="alternate" hreflang="ko" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/ko/">
<link rel="alternate" hreflang="es" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/es/">
<link rel="alternate" hreflang="pt-BR" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/pt-BR/">
<link rel="alternate" hreflang="de" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/de/">
<link rel="alternate" hreflang="fr" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/fr/">
<link rel="alternate" hreflang="x-default" href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/">
```

   Each page's `<link rel="canonical">` points to itself (not to English).
4. Add every language URL to `docs/sitemap.xml` (and ping with the existing
   `docs/launch/indexnow.js`).
5. A small language menu in the header (plain links, no script, no auto-redirect:
   Google warns against redirecting by browser language).
6. Per-language `<title>` and `<meta name="description">`: use the search words
   from `store-listing.md`.

## Hero texts

| Lang | Title (`<title>` / h1) | Sub line |
|---|---|---|
| ja | Mirror for Claude（ベータ版）：Claude Code の全チャットをライブで見て、どこからでも許可 | 小窓・ターミナル・スマホから、コマンドの許可や Claude の質問に答えられます。依存ゼロ、すべてローカル、個人利用は無料。 |
| zh-CN | Mirror for Claude（Beta）：实时查看所有 Claude Code 会话，随时随地批准 | 在小窗、终端或手机上批准命令、回答 Claude 的提问。零依赖，全部本地运行，个人使用免费。 |
| zh-TW | Mirror for Claude（Beta）：即時查看所有 Claude Code 對話，隨時隨地核准 | 在小視窗、終端機或手機上核准指令、回答 Claude 的提問。零相依套件，全部在本機執行，個人使用免費。 |
| ko | Mirror for Claude (베타): 모든 Claude Code 세션을 실시간으로, 어디서든 승인 | 작은 창, 터미널, 폰에서 명령을 승인하고 Claude 의 질문에 답하세요. 의존성 0, 전부 로컬, 개인 사용 무료. |
| es | Mirror for Claude (beta): todos tus chats de Claude Code en vivo, apruébalos desde donde estés | Aprueba comandos y responde a Claude desde una ventanita, la terminal o el móvil. Sin dependencias, todo local, gratis para uso personal. |
| pt-BR | Mirror for Claude (beta): todos os chats do Claude Code ao vivo, aprove de qualquer lugar | Aprove comandos e responda ao Claude numa janelinha, no terminal ou no celular. Zero dependências, tudo local, grátis para uso pessoal. |
| de | Mirror for Claude (Beta): alle Claude-Code-Chats live, freigeben von überall | Befehle erlauben und Claudes Fragen beantworten, im Mini-Fenster, im Terminal oder auf dem Handy. Keine Abhängigkeiten, alles lokal, kostenlos für den privaten Gebrauch. |
| fr | Mirror for Claude (bêta) : tous vos chats Claude Code en direct, à valider de partout | Autorisez les commandes et répondez à Claude depuis une mini-fenêtre, le terminal ou votre téléphone. Aucune dépendance, tout en local, gratuit pour un usage personnel. |
| ru | Mirror for Claude (бета): все чаты Claude Code вживую, разрешения откуда угодно | Разрешайте команды и отвечайте Claude из мини-окна, терминала или с телефона. Без зависимостей, всё локально, бесплатно для личного использования. |
| hi | Mirror for Claude (बीटा): हर Claude Code चैट लाइव देखें, कहीं से भी अनुमति दें | छोटी विंडो, टर्मिनल या फ़ोन से कमांड को अनुमति दें और Claude के सवालों के जवाब दें। कोई dependency नहीं, सब कुछ लोकल, निजी उपयोग के लिए मुफ़्त। |

Footer line for every language: "Not affiliated with Anthropic" in that language
(see the end of each README in `readme/`).
