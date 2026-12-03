<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Логотип Mirror for Claude"></p>

<h1 align="center">Mirror for Claude <sup>бета</sup></h1>

<p align="center">Все чаты Claude Code вживую: разрешайте команды и отвечайте на вопросы из мини-окна, терминала или с телефона. Ноль зависимостей, всё локально, бесплатно для личного использования.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Сайт</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>Скачать</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>Участвовать</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | Русский</p>

> Перевод английского README; при расхождениях верна английская версия. Русского интерфейса пока нет (есть 9 языков: английский, немецкий, французский и др.) — помощь с переводом приветствуется.

### За 10 секунд

> **Хватит переключаться через Alt+Tab, чтобы проверить Claude Code.** Пять чатов: один ждёт вашего *Разрешить*, другой закончил десять минут назад, третий упёрся в лимит. Mirror for Claude показывает их все в одном маленьком окне (или на телефоне), а вы отвечаете одной клавишей.

| 👀 Все чаты вживую | ✅ `A` — разрешить, `D` — запретить | 📱 Ответ с телефона | 🛡️ Защита и откат | 💰 Лимиты и расходы |
|---|---|---|---|---|
| Самое срочное сверху, каждый шаг с командой и выводом | Засчитывается первый ответ — в редакторе или в плеере | QR-код по Wi-Fi или кнопки в уведомлениях | `rm -rf`, force-push и `.env` — красным; можно вернуть файлы задачи | Недельный лимит, стоимость задачи, 5-часовое окно |

Он читает собственные журналы чатов Claude Code, поэтому следит за Claude везде: в терминале, VS Code, Cursor, Windsurf, JetBrains и любом другом редакторе.

> **Бета:** автор пользуется им каждый день, он протестирован на Windows, macOS и Linux, но ещё молод. Сообщайте о странностях в [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues).

Работает на **Windows, macOS и Linux**. Нужен только **Node.js 18 или новее**.

![Mirror for Claude в работе](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## Установка (двойной щелчок)

1. [Скачайте mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) и распакуйте или выполните `git clone`.
2. Дважды щёлкните установщик для вашей системы:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

Он проверит, что нужно (Node.js, Claude Code, редактор), предложит исправить недостающее, всё настроит и откроет подходящий плеер. Права администратора не нужны. Не перемещайте папку (её использует Claude Code; после перемещения запустите установщик снова). Удаление: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS) или `sh Uninstall.command` (Linux).

Расширение для редактора (кнопка **Mirror** в строке состояния) есть в [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) и [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium), а также как плагин Claude Code:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

Из терминала:

```sh
node setup.js            # установить (node setup.js --check — только проверка)
node setup.js --uninstall
```

Установщик добавляет несколько небольших hooks в `settings.json` Claude Code (остальные настройки и hooks сохраняются, заранее делается копия; файл с повреждённым JSON не трогается). **Пока плеер не открыт, hooks ничего не делают** — Claude Code ведёт себя как раньше.

## Плееры

| | Оконный плеер (любая ОС) | Оконный плеер Windows | Терминальный плеер |
|---|---|---|---|
| ОС | Windows, macOS, Linux | Windows 10 и 11 | Windows, macOS, Linux |
| Запуск | `node mirror_web.js` | кнопка **Mirror** в VS Code | `node mirror.js` |
| Вид | маленькое окно-приложение (Chrome, Edge, Brave, Chromium) | окно поверх всех | ваш терминал |

## Возможности

- **Все чаты сразу**, самое срочное сверху, с метками: Approval, Processing, Compacting, Done, Waiting, Idle.
- **Разрешить / Разрешать всегда / Запретить**. Редактор или терминал по-прежнему спрашивают; засчитывается первый ответ.
- **Вопросы Claude** — с вариантами или своим ответом («Other»).
- **Переписка** как в панели Claude: сообщения, ответы (блоки кода с кнопкой копирования), каждый шаг с командой и выводом.
- **Уведомления**, когда чат закончил или ждёт вас: звук и системное уведомление; также в ntfy, Slack, Discord, Teams (с «тихими часами»).
- **Защита от опасных команд** и **сигнал о секретах**: спрашивает заранее, даже в auto-режиме, причина — красным.
- **Откат задачи**: в git-проекте файлы сохраняются в `refs/mirror/snapshots` при каждом сообщении (HEAD, ветки, индекс и игнорируемые файлы не трогаются).
- **Полоса недельного лимита** (то же число, что `/usage`), 5-часовое окно, оценка стоимости.
- **Локальный голосовой ввод** (Parakeet / Whisper, ничего не уходит в облако).

### Клавиши

Оконный плеер: `a` разрешить, `A` разрешать всегда, `d` запретить, `1`-`9` выбрать ответ, `Enter` отправить, `Esc` отменить вопрос, `n` следовать за новым чатом, `l` список чатов, `s` звук, `t` тема, `m` мини-вид.

## Конфиденциальность и безопасность

Всё остаётся на вашем компьютере. Сервер слушает только `127.0.0.1`, каждый запрос требует случайного ключа, который меняется при каждом запуске, запросы с других веб-страниц отклоняются. Наружу уходит только то, что вы включили сами: телефон по Wi-Fi, уведомления и полоса лимита (запрос к `api.anthropic.com`).

## Лицензия

Бесплатно для личного использования, обучения, исследований и некоммерческих организаций по [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) (исходный код открыт для чтения, но это не open-source-лицензия). Продажа или использование в коммерческом продукте требуют отдельной лицензии. Название, логотип и дизайн защищены ([NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)).

Mirror for Claude — независимый проект, не созданный и не одобренный Anthropic.
