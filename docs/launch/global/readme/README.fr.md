<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Logo de Mirror for Claude"></p>

<h1 align="center">Mirror for Claude <sup>bêta</sup></h1>

<p align="center">Suivez chaque chat Claude Code en direct, et autorisez des commandes ou répondez aux questions depuis une mini-fenêtre, votre terminal ou votre téléphone. Aucune dépendance, tout en local, gratuit pour un usage personnel.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Site</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>Télécharger</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>Contribuer</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | Français</p>

> Traduction du README anglais ; en cas de différence, la version anglaise fait foi.

### En 10 secondes

> **Arrêtez de faire Alt+Tab pour surveiller Claude Code.** Cinq chats tournent : l'un attend votre *Autoriser*, un autre a fini il y a dix minutes, un troisième a atteint sa limite d'utilisation. Mirror for Claude les affiche tous dans une petite fenêtre (ou sur votre téléphone) et vous répondez d'une touche.

| 👀 Chaque chat, en direct | ✅ `A` autorise, `D` refuse | 📱 Répondre depuis le téléphone | 🛡️ Garde et annulation | 💰 Barre d'utilisation et plafonds |
|---|---|---|---|---|
| Le plus urgent d'abord, chaque étape avec sa commande et sa sortie | La première réponse compte, éditeur ou player | QR code en Wi-Fi, ou Autoriser / Refuser dans les notifications | `rm -rf`, force-push et `.env` en rouge ; remettre les fichiers d'une tâche | Limite hebdomadaire, coût de la tâche, fenêtre de 5 heures |

Il lit les journaux de chat de Claude Code lui-même, donc il suit Claude partout où il tourne : terminal, VS Code, Cursor, Windsurf, JetBrains ou tout autre éditeur.

> **Bêta :** l'auteur l'utilise tous les jours et il est testé sous Windows, macOS et Linux, mais il est encore jeune. Signalez tout comportement étrange dans les [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues).

Fonctionne sous **Windows, macOS et Linux**. Il suffit de **Node.js 18 ou plus récent**.

![Mirror for Claude en action](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## Installation (double-clic)

1. [Téléchargez mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) et décompressez-le, ou faites `git clone`.
2. Double-cliquez sur l'installateur de votre système :

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

Il vérifie ce qu'il faut (Node.js, Claude Code, un éditeur), propose de Réparer ce qui manque, configure tout et ouvre le player le mieux adapté. Aucun droit administrateur requis. Laissez le dossier à sa place (Claude Code l'utilise ; après un déplacement, relancez l'installateur). Pour désinstaller : `Uninstall.cmd` (Windows), `Uninstall.command` (macOS) ou `sh Uninstall.command` (Linux).

- **Windows** peut demander « Voulez-vous exécuter ce fichier ? » : choisissez **Exécuter**.
- **macOS** peut indiquer que le fichier « ne peut pas être ouvert » : dans **Réglages Système > Confidentialité et sécurité**, cliquez sur **Ouvrir quand même**.

Sur le téléphone : dans le menu du player, choisissez **Phone** et scannez le code.

L'extension d'éditeur (bouton **Mirror** dans la barre d'état) est sur le [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) et sur [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium), et aussi en plugin Claude Code :

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

Depuis un terminal :

```sh
node setup.js            # installer (node setup.js --check vérifie seulement)
node setup.js --uninstall
```

L'installateur ajoute quelques petits hooks au `settings.json` de Claude Code (vos autres réglages et hooks sont conservés, une sauvegarde est faite avant ; un fichier au JSON cassé n'est jamais touché). **Tant qu'aucun player n'est ouvert, les hooks ne font rien** : Claude Code se comporte exactement comme avant.

## Ouvrir un player

| | Player fenêtre (tout système) | Player fenêtre Windows | Player terminal |
|---|---|---|---|
| Systèmes | Windows, macOS, Linux | Windows 10 et 11 | Windows, macOS, Linux |
| Lancer | `node mirror_web.js` | bouton **Mirror** dans VS Code | `node mirror.js` |
| Aspect | petite fenêtre d'app (Chrome, Edge, Brave, Chromium) | fenêtre toujours au premier plan | votre terminal |

## Ce qu'il fait

- **Tous les chats à la fois**, le plus urgent d'abord, avec une étiquette : Approval, Processing, Compacting, Done, Waiting, Idle.
- **Autoriser / Toujours autoriser / Refuser**. L'éditeur ou le terminal demande toujours ; la première réponse l'emporte.
- **Les questions de Claude**, à choix multiple ou avec votre propre réponse (« Other »).
- **La conversation** comme dans le panneau de Claude : messages, réponses (blocs de code avec bouton copier), chaque étape avec commande et sortie.
- **Alertes** quand un chat se termine ou a besoin de vous : son et notification ; aussi vers ntfy, Slack, Discord, Teams (avec heures calmes).
- **Garde contre les dangers** et **alarme de secrets** : demande d'abord, même en mode auto, avec la raison en rouge.
- **Annuler une tâche** : dans un projet git, les fichiers sont sauvegardés sous `refs/mirror/snapshots` à chaque message (HEAD, branches, index et fichiers ignorés ne sont pas touchés).
- **Barre d'utilisation hebdomadaire** (le même chiffre que `/usage`), fenêtre de 5 heures, coût estimé.
- **Dictée vocale locale** (Parakeet / Whisper, rien ne part dans le cloud).
- **Interface en 9 langues**, dont le français. Vos mots et ceux de Claude ne sont jamais traduits.

### Touches

Player fenêtre : `a` autoriser, `A` toujours autoriser, `d` refuser, `1`-`9` choisir une réponse, `Enter` valider, `Esc` annuler une question, `n` suivre le chat le plus récent, `l` liste des chats, `s` son, `t` thème, `m` vue mini.

## Confidentialité et sécurité

Tout reste sur votre ordinateur. Le serveur n'écoute que sur `127.0.0.1`, chaque requête exige une clé aléatoire qui change à chaque démarrage, et les requêtes d'autres pages web sont refusées. Ne sort de l'ordinateur que ce que vous activez : téléphone en Wi-Fi, alertes et barre d'utilisation (interroge `api.anthropic.com`).

## Licence

Gratuit pour l'usage personnel, l'apprentissage, la recherche et les associations sous la [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) (code source disponible ; ce n'est pas une licence open source). La vente ou l'usage dans un produit commercial nécessite une licence distincte. Le nom, le logo et le design sont réservés ([NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)).

Mirror for Claude est un projet indépendant, ni créé ni approuvé par Anthropic.
