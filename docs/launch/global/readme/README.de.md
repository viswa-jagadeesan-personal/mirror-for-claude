<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Logo von Mirror for Claude"></p>

<h1 align="center">Mirror for Claude <sup>Beta</sup></h1>

<p align="center">Sieh jeden Claude-Code-Chat live und erlaube Befehle oder beantworte Fragen aus einem Mini-Fenster, deinem Terminal oder auf dem Handy. Keine Abhängigkeiten, alles lokal, kostenlos für den privaten Gebrauch.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Website</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>Download</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>Mitmachen</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | Deutsch</p>

> Übersetzung der englischen README; bei Abweichungen gilt die englische Fassung.

### In 10 Sekunden

> **Schluss mit Alt+Tab, nur um nach Claude Code zu sehen.** Fünf Chats laufen: einer wartet auf *Erlauben*, einer ist seit zehn Minuten fertig, einer hängt am Nutzungslimit. Mirror for Claude zeigt alle in einem kleinen Fenster (oder auf dem Handy), und du antwortest mit einer Taste.

| 👀 Jeder Chat, live | ✅ `A` erlaubt, `D` lehnt ab | 📱 Antworten vom Handy | 🛡️ Schutz und Rückgängig | 💰 Nutzungsbalken und Grenzen |
|---|---|---|---|---|
| Das Dringendste zuerst, jeder Schritt mit Befehl und Ausgabe | Wer zuerst antwortet, Editor oder Player, gilt | QR-Code im WLAN oder Erlauben / Ablehnen als Benachrichtigung | `rm -rf`, Force-Push und `.env` in Rot; Dateien einer Aufgabe zurückholen | Wochenlimit, Kosten der Aufgabe, 5-Stunden-Fenster |

Es liest die eigenen Chat-Protokolle von Claude Code und folgt Claude daher überallhin: Terminal, VS Code, Cursor, Windsurf, JetBrains oder jeder andere Editor.

> **Beta:** Der Autor nutzt es täglich, getestet unter Windows, macOS und Linux, aber es ist noch jung. Bitte melde Auffälligkeiten unter [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues).

Läuft unter **Windows, macOS und Linux**. Braucht nur **Node.js 18 oder neuer**.

![Mirror for Claude bei der Arbeit](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## Einrichten (Doppelklick)

1. [mirror-for-claude.zip herunterladen](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) und entpacken, oder `git clone`.
2. Den Installer für dein System doppelklicken:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

Er prüft, was nötig ist (Node.js, Claude Code, ein Editor), bietet für Fehlendes eine Reparatur an, richtet alles ein und öffnet den passenden Player. Keine Administratorrechte nötig. Lass den Ordner, wo er ist (Claude Code nutzt ihn; nach dem Verschieben den Installer erneut starten). Entfernen: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS) oder `sh Uninstall.command` (Linux).

- **Windows** fragt beim ersten Mal eventuell „Möchten Sie diese Datei ausführen?“: **Ausführen** wählen.
- **macOS** meldet eventuell, dass die Datei „nicht geöffnet werden kann“: unter **Systemeinstellungen > Datenschutz & Sicherheit** auf **Dennoch öffnen** klicken.

Auf dem Handy: im Menü des Players **Phone** wählen und den Code scannen.

Die Editor-Erweiterung (der **Mirror**-Knopf in der Statusleiste) gibt es im [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) und bei [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium), außerdem als Claude-Code-Plugin:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

Im Terminal:

```sh
node setup.js            # einrichten (node setup.js --check prüft nur)
node setup.js --uninstall
```

Der Installer fügt der `settings.json` von Claude Code ein paar kleine Hooks hinzu (deine anderen Einstellungen und Hooks bleiben, vorher wird eine Sicherung gespeichert; eine Datei mit kaputtem JSON wird nie angefasst). **Solange kein Player offen ist, tun die Hooks nichts**, Claude Code verhält sich dann genau wie vorher.

## Einen Player öffnen

| | Fenster-Player (jedes System) | Windows-Fenster-Player | Terminal-Player |
|---|---|---|---|
| Läuft auf | Windows, macOS, Linux | Windows 10 und 11 | Windows, macOS, Linux |
| Starten | `node mirror_web.js` | **Mirror**-Knopf in VS Code | `node mirror.js` |
| Aussehen | kleines App-Fenster (Chrome, Edge, Brave, Chromium) | Fenster immer im Vordergrund | dein Terminal |

## Was es kann

- **Alle Chats auf einmal**, das Dringendste zuerst, mit Etikett: Approval, Processing, Compacting, Done, Waiting, Idle.
- **Erlauben / Immer erlauben / Ablehnen**. Editor oder Terminal fragen weiterhin; die erste Antwort zählt.
- **Claudes Fragen** mit Auswahl oder eigener Antwort („Other“).
- **Das Gespräch** wie in Claudes Panel: Nachrichten, Antworten (Codeblöcke mit Kopierknopf), jeder Schritt mit Befehl und Ausgabe.
- **Hinweise**, wenn ein Chat fertig ist oder dich braucht: Ton und Desktop-Benachrichtigung; auch an ntfy, Slack, Discord, Teams (mit Ruhezeiten).
- **Gefahrenschutz** und **Geheimnis-Alarm**: fragt vorher, auch im Auto-Modus, mit dem Grund in Rot.
- **Aufgabe rückgängig machen**: in Git-Projekten werden die Dateien bei jeder Nachricht unter `refs/mirror/snapshots` gesichert (HEAD, Branches, Staging und ignorierte Dateien bleiben unberührt).
- **Wöchentlicher Nutzungsbalken** (dieselbe Zahl wie `/usage`), 5-Stunden-Fenster, Kostenschätzung.
- **Lokale Spracheingabe** (Parakeet / Whisper, nichts geht in die Cloud).
- **Oberfläche in 9 Sprachen**, auch Deutsch. Deine und Claudes eigene Worte werden nie übersetzt.

### Tasten

Fenster-Player: `a` erlauben, `A` immer erlauben, `d` ablehnen, `1`-`9` Antwort wählen, `Enter` absenden, `Esc` Frage abbrechen, `n` dem neuesten Chat folgen, `l` Chatliste, `s` Ton, `t` Design, `m` Mini-Ansicht.

## Datenschutz und Sicherheit

Alles bleibt auf deinem Rechner. Der Server lauscht nur auf `127.0.0.1`, jede Anfrage braucht einen zufälligen Schlüssel, der bei jedem Start neu ist, und Anfragen anderer Webseiten werden abgewiesen. Nur was du selbst einschaltest, verlässt den Rechner: Handy im WLAN, Hinweise und der Nutzungsbalken (fragt `api.anthropic.com`).

## Lizenz

Kostenlos für private Nutzung, Lernen, Forschung und gemeinnützige Organisationen unter der [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) (Quelltext einsehbar, aber keine Open-Source-Lizenz). Verkauf oder Einsatz in einem kommerziellen Produkt erfordert eine eigene Lizenz. Name, Logo und Design sind vorbehalten ([NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)).

Mirror for Claude ist ein unabhängiges Projekt und wird von Anthropic weder entwickelt noch unterstützt.
