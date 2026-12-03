# Global launch plan: Mirror for Claude (beta) outside the English web

Research done 2026-12-03 (web search and each site's own rules pages where they
could be read). Nothing here has been posted, submitted or signed up for.

Wording rules (same as `docs/launch/README.md`, in every language):

- always **beta** (ベータ版 / 测试版 (Beta) / 베타 / бета / beta);
- **free for personal use**, **source-available** under PolyForm Noncommercial 1.0.0.
  Never "open source" / オープンソース / 开源 / 오픈소스 / открытый код / código aberto;
- "for Claude Code", **not affiliated with Anthropic** (Anthropic とは無関係 / 与 Anthropic 无关 /
  Anthropic과 무관 / не связан с Anthropic);
- only numbers that are in the main README (Node 18+, 0 dependencies, 9 UI languages,
  the Redmi 9 Power phone timings). No ratings, star counts, user counts or testimonials.

Links used in every draft:

- Repo: https://github.com/viswa-jagadeesan-personal/mirror-for-claude
- Site: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/
- VS Code Marketplace / Open VSX: `viswa-jagadeesan.claude-mini-player`
- Claude Code plugin: `/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude`
  then `/plugin install mirror-for-claude@mirror-for-claude`

---

## 1. Top 10 (ranked)

Ranking = (how many Claude Code users are there) x (self-made tools welcome by the
rules) / (effort and risk). Audience figures are what the site itself showed on
2026-12-03; "n/a" = not published.

| # | Place | Country / language | Why | Effort |
|---|---|---|---|---|
| 1 | **Zenn** (article, topic `claudecode`) | Japan, ja | Topic `claudecode` showed **13,652 articles**: the biggest Claude Code writing scene outside English. Tool articles fine if they teach; one promo line at the end allowed. App UI is already in Japanese. | Medium (article + screenshots) |
| 2 | **Qiita** (tag `ClaudeCode`) | Japan, ja | Tag showed **11,676 posts / 27,047 followers**. Own-tool articles allowed when the main aim is technical explanation. | Medium |
| 3 | **GeekNews "Show GN"** (news.hada.io/show) | Korea, ko | The Korean Hacker News. Show GN is the official place for your own working project; Claude Code tools appear there every week (session-hub, cc-safety-check ...). | Low (title + 5-10 lines) |
| 4 | **V2EX /go/create (分享创造)** | China, zh-CN | Official node for showing your own work; a Claude node with 1,374 topics. Asks for no AI-written text: owner must rewrite the draft in his own voice. | Low-medium |
| 5 | **X Japan** (#ClaudeCode, 日本語) | Japan, ja | Japanese dev X is very active on Claude Code; Zenn/Qiita links spread through it and Hatena Bookmark. | Low |
| 6 | **Juejin (稀土掘金)** article | China, zh-CN | Large Chinese dev article site; "tool introduction" is a listed technical-article type, but pure promotion is banned: post the how-it-works article, not an ad. | Medium |
| 7 | **Habr**: once in hub "Я пиарюсь", or a real technical article in the AI / Programming hubs (not "Open source": the licence is not) | Russia + CIS, ru | Largest Russian dev site. Rules: ads only in company blogs or **once** in "Я пиарюсь". A technical article must pass the sandbox for a new account (no AI-generated text). | High (account / sandbox) |
| 8 | **TabNews** ("Pitch:" title) | Brazil, pt-BR | Brazil's dev community has an explicit, allowed format for your own project ("Pitch" in the title) and likes the technical story. UI already in Portuguese. | Low |
| 9 | **note + X (Japanese)** for a non-technical "why I built it" story | Japan, ja | Reaches the vibe-coder / non-engineer Claude Code crowd that Zenn and Qiita do not. Lets Hatena Bookmark pick it up naturally (do not self-bookmark). | Low |
| 10 | **Disquiet (디스콰이엇)** maker log | Korea, ko | Korean maker community built around launches and dev logs (720k cumulative users reported in a 2023 article). Good second Korean place after GeekNews. | Low |

Next tier (worth one post each once the top 10 are done):

| Place | Country | Note |
|---|---|---|
| r/developersIndia "I made this" flair / monthly Showcase Sunday | India, en | Self-promotion heavily restricted; use the flair, demo GIF, backstory; one launch only. Hindi UI exists; Hindi X post below. |
| velog (blog post) | Korea, ko | Korean dev blogging; good home for the Korean technical article (adapt the Qiita one). |
| SegmentFault (思否) article | China, zh-CN | Community rules list "推广引流" as spam: only the technical article, no CTA. |
| Viblo | Vietnam, vi | ML spam filter hides promotional posts; a how-it-works article in Vietnamese would be needed (no Vietnamese UI yet). |
| X in ES / PT / DE / FR / HI / KO / ZH | many | Short posts in `x-posts.md`. |
| Mastodon (fosstodon.org is off-topic: it expects FOSS; use chaos.social / mastodon.social with #ClaudeCode) | DE/FR | Low effort, small reach. |
| Claude Code Discords / Telegram groups by language (e.g. Japanese "Claude Code" community Discords, Chinese Telegram groups) | many | Most are invite-only and have a #showcase rule; join, read the pinned rules, post once in the showcase channel. Not verified individually. |

## 2. Places dropped, and why

| Place | Why not |
|---|---|
| **LINUX DO** (linux.do, China) | Its self-promotion channel "开源推广" requires the project to be **fully open source** and to link back to LINUX DO. Mirror is source-available (PolyForm Noncommercial), so it does not qualify; other promotion is "违规推广". Rules page refused automated reading (403); based on search snippets of the announcement t/1776670. |
| **Zhihu** answers | Posting a tool as an answer to unrelated questions is treated as 营销 / 导流. Only answer if someone asks exactly this; not planned. |
| **Hatena Bookmark** (self-bookmarking) | Bookmarking your own article to push it is the textbook "spam bookmark" case. Let readers bookmark the Zenn/Qiita article. |
| **PTT Soft_Job** (Taiwan) | Board is about jobs/careers; promotion and activities must be pinned/approved by the moderator. Taiwan is better reached by the zh-TW X post and Threads. |
| **LinuxFr.org / Journal du Hacker** (France) | Communities centred on free/libre software; a non-libre licence will be criticised. Not worth the downside. Could not verify Journal du Hacker's rule page. |
| **fosstodon.org** | FOSS-only instance. |
| **Habr outside "Я пиарюсь"** as a product ad | Rule: advertising only in company blogs or once in "Я пиарюсь"; otherwise ReadOnly. |
| **Juejin 沸点 short promo / comments** | Ads in comments are banned; use only the full article. |

## 3. Country notes (read before posting)

- **Japan.** Both Zenn and Qiita want *knowledge*, not ads: lead with the problem
  (missed "Allow?" prompts while several Claude Code sessions run) and how hooks +
  JSONL records solve it; one product line at the end. Zenn: `published: false`
  in the draft, owner switches it on. Best time: weekday 8-9 or 12-13 JST.
- **China.** Anthropic does not offer Claude in mainland China, but V2EX/Juejin
  readers use Claude Code anyway (the V2EX Claude node is full of it). Keep the
  posts strictly about the tool; **never** discuss access, accounts or proxies.
  V2EX: no AI-generated text, so the owner should rewrite the draft in his own
  words and answer replies personally.
- **Russia.** Same access situation; Habr readers use Claude Code. Same rule:
  nothing about getting access. The sandbox rejects AI-written text: treat
  `ru-habr.md` as an outline and rewrite it in your own words, or post the
  short version once in "Я пиарюсь".
- **Korea.** GeekNews: title format `Show GN: Mirror for Claude - <한 줄 설명>`,
  only working things people can try without sign-up (OK: zip / Marketplace).
  Do not resubmit the same project within the waiting period. The app has no
  Korean UI yet: say so honestly, and consider adding `ko` to `web_i18n.json`
  before the Korean launch (cheap, raises Korean reach a lot).
- **Brazil.** TabNews: title must start with `Pitch:`; share the technical story.
- **India.** English is fine; the Hindi X post is a friendly extra. Use the
  "I made this" flair on r/developersIndia, demo GIF, backstory, one post.

## 4. Order (one or two a day, answer every reply in the first hours)

1. Day 1: Zenn article + X JA post linking it.
2. Day 2: GeekNews Show GN + X KO.
3. Day 3: V2EX 分享创造 + X ZH (zh-CN and zh-TW).
4. Day 4: Qiita article (different angle: the hooks/records how-to).
5. Day 5: TabNews Pitch + X PT, X ES.
6. Day 6: Juejin article.
7. Day 7: X DE, FR, HI; Disquiet maker log; note (ja).
8. Later: Habr (after the account can publish), r/developersIndia Showcase Sunday, velog.

Track with `node stats.js` as in the English plan.

## 5. Needs the owner's own account (nothing can be done for him)

| Place | What is needed |
|---|---|
| Zenn | Zenn account (GitHub login works); optional GitHub-linked repo for articles |
| Qiita | Qiita account |
| GeekNews | Account; new accounts must wait before the first post (time shown on the submit page) |
| V2EX | Account (registration may need an invite code or phone, it changes); write the post personally |
| Juejin | Account (phone number) |
| Habr | Account; first article goes through the sandbox and needs an invite, or one post in "Я пиарюсь" |
| TabNews | Account (email) |
| X | The owner's X account (or a project account) |
| note / Disquiet / velog / Reddit | Accounts |
| VS Code Marketplace | Publisher `viswa-jagadeesan` login to publish the localized description (section 6) |

## 6. Free localization quick wins

1. **Translated READMEs** (drafts in `readme/`): ja, zh-CN, zh-TW, ko, es, pt-BR,
   de, fr, ru, hi. When ready, copy to the repo root as `README.<lang>.md` and add
   one language line under the title of `README.md`:
   `English | [日本語](README.ja.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Português](README.pt-BR.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [हिन्दी](README.hi.md)`.
   The drafts use absolute picture links, so they work from any folder.
2. **Marketplace / Open VSX listing in other languages**: VS Code shows a
   translated `displayName` and `description` when the add-on ships
   `package.nls.<lang>.json` files. Ready-made text in `store-listing.md`.
3. **Website**: translated hero + `hreflang` plan in `site-localization.md`
   (one page per language under `docs/<lang>/index.html`, no build step).
4. **Search words per language** for the Marketplace keywords, GitHub topics
   and page titles: `store-listing.md`.
5. **Add Korean (and later Russian, Vietnamese, Indonesian, Turkish) to the UI**:
   `web_i18n.json` already holds 8 languages; Korean is the gap that matters most
   for rank 3 and 10 above.

## Files in this folder

| File | What |
|---|---|
| `README.md` | this plan |
| `ja-zenn.md` | Zenn article (ja) |
| `ja-qiita.md` | Qiita article (ja), technical angle |
| `ja-note.md` | short note / X long-post story (ja) |
| `zh-v2ex.md` | V2EX 分享创造 post (zh-CN) |
| `zh-juejin.md` | Juejin article (zh-CN) |
| `ko-geeknews.md` | Show GN post + Disquiet maker log (ko) |
| `ru-habr.md` | Habr article + short "Я пиарюсь" version (ru) |
| `pt-tabnews.md` | TabNews Pitch (pt-BR) |
| `x-posts.md` | short posts: JA, ZH (CN/TW), KO, ES, PT, DE, FR, HI, RU |
| `store-listing.md` | Marketplace `package.nls.*.json` text + keywords per language |
| `site-localization.md` | hreflang plan and translated hero texts |
| `readme/README.*.md` | translated READMEs (10 languages) |

Translations were written carefully but not by native speakers: before posting,
have a native speaker skim each one (especially ko, ru, hi), and on V2EX / Habr
rewrite in your own words as those sites ask.

## Sources checked

- GeekNews guidelines: https://news.hada.io/guidelines ; Show list: https://news.hada.io/show
- V2EX node and FAQ: https://www.v2ex.com/go/create , https://www.v2ex.com/faq , https://www.v2ex.com/about , https://www.v2ex.com/go/claude
- Zenn terms and guideline: https://zenn.dev/terms , https://zenn.dev/guideline , topic https://zenn.dev/topics/claudecode
- Qiita community guideline: https://help.qiita.com/ja/articles/qiita-community-guideline , tag https://qiita.com/tags/claudecode
- Habr rules and sandbox: https://habr.com/ru/docs/help/rules/ , https://habr.com/docs/help/sandbox , https://habr.com/sandbox/start , hub https://habr.com/ru/hubs/i_am_advertising/
- LINUX DO open-source promotion: https://linux.do/t/1776670 (search snippets only)
- Juejin rules (archived): https://juejin.cn/post/6844903448794808328 ; SegmentFault: https://segmentfault.com/tos/community
- TabNews FAQ: https://tabnews.com.br/faq
- r/developersIndia self-promotion rules (mirrored copies): https://www.reddit.com/r/developersIndia/wiki/rules
- Viblo spam announcement: https://viblo.asia/announcements/3Q75wk2B5Wb
- Disquiet size (2023): https://zdnet.co.kr/view/?no=20221023203551 , https://yozm.wishket.com/magazine/product-valley/products/disquiet/
