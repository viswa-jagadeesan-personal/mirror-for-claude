<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Mirror for Claude लोगो"></p>

<h1 align="center">Mirror for Claude <sup>बीटा</sup></h1>

<p align="center">हर Claude Code चैट को लाइव देखें, और एक छोटी विंडो, टर्मिनल या फ़ोन से कमांड को अनुमति दें या Claude के सवालों के जवाब दें। कोई dependency नहीं, सब कुछ आपके कंप्यूटर पर, निजी उपयोग के लिए मुफ़्त।<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>वेबसाइट</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>डाउनलोड</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>योगदान दें</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | हिन्दी</p>

> यह अंग्रेज़ी README का अनुवाद है; कोई अंतर हो तो अंग्रेज़ी संस्करण मान्य है।

### 10 सेकंड में

> **Claude Code देखने के लिए बार-बार Alt+Tab करना बंद करें।** पाँच चैट चल रही हैं: एक आपके *Allow* का इंतज़ार कर रही है, एक दस मिनट पहले खत्म हो गई, एक usage limit पर रुक गई। Mirror for Claude इन सबको एक छोटी विंडो (या आपके फ़ोन) में दिखाता है, और आप एक बटन से जवाब देते हैं।

| 👀 हर चैट, लाइव | ✅ `A` अनुमति, `D` मना | 📱 फ़ोन से जवाब | 🛡️ ख़तरे से सुरक्षा और Undo | 💰 उपयोग बार और सीमाएँ |
|---|---|---|---|---|
| सबसे ज़रूरी सबसे ऊपर, हर स्टेप की कमांड और आउटपुट के साथ | एडिटर या प्लेयर, जो पहले जवाब दे वही मान्य | Wi-Fi पर QR कोड, या नोटिफ़िकेशन में Allow / Deny | `rm -rf`, force-push और `.env` लाल रंग में; किसी टास्क की फ़ाइलें वापस लाएँ | साप्ताहिक सीमा, टास्क की लागत, 5 घंटे की विंडो |

यह Claude Code के अपने चैट रिकॉर्ड पढ़ता है, इसलिए Claude जहाँ भी चले वहाँ साथ रहता है: टर्मिनल, VS Code, Cursor, Windsurf, JetBrains या कोई और एडिटर।

> **बीटा:** लेखक इसे रोज़ इस्तेमाल करते हैं और यह Windows, macOS और Linux पर टेस्ट किया गया है, पर अभी नया है। कुछ भी अजीब लगे तो [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues) में बताएँ।

**Windows, macOS और Linux** पर चलता है। बस **Node.js 18 या नया** चाहिए।

![Mirror for Claude काम करते हुए](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## सेटअप (डबल-क्लिक)

1. [mirror-for-claude.zip डाउनलोड करें](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) और unzip करें, या `git clone` करें।
2. अपने सिस्टम का इंस्टॉलर डबल-क्लिक करें:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

यह ज़रूरी चीज़ें (Node.js, Claude Code, एडिटर) जाँचता है, जो कमी हो उसके लिए Fix देता है, सब सेट करता है और आपके कंप्यूटर के लिए सबसे अच्छा प्लेयर खोलता है। Admin अधिकार की ज़रूरत नहीं। फ़ोल्डर को उसकी जगह रहने दें (Claude Code इसे इस्तेमाल करता है; हटाया हो तो इंस्टॉलर फिर से चलाएँ)। हटाने के लिए: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS) या `sh Uninstall.command` (Linux)।

फ़ोन पर: प्लेयर के मेनू में **Phone** चुनें और कोड स्कैन करें।

एडिटर ऐड-ऑन (स्टेटस बार में **Mirror** बटन) [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) और [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium) पर है, और Claude Code प्लगइन के रूप में भी:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

इंस्टॉलर Claude Code की `settings.json` में कुछ छोटे hooks जोड़ता है (आपकी बाकी सेटिंग्स और hooks वैसे ही रहते हैं, पहले बैकअप बनता है)। **जब कोई प्लेयर खुला न हो, hooks कुछ नहीं करते**, इसलिए Claude Code पहले जैसा ही चलता है।

## प्लेयर खोलें

| | विंडो प्लेयर (कोई भी सिस्टम) | Windows विंडो प्लेयर | टर्मिनल प्लेयर |
|---|---|---|---|
| सिस्टम | Windows, macOS, Linux | Windows 10 और 11 | Windows, macOS, Linux |
| शुरू करें | `node mirror_web.js` | VS Code में **Mirror** बटन | `node mirror.js` |

## यह क्या करता है

- **सारी चैट एक साथ**, सबसे ज़रूरी पहले, टैग के साथ: Approval, Processing, Compacting, Done, Waiting, Idle।
- **Allow / Always allow / Deny**। एडिटर या टर्मिनल भी पहले की तरह पूछता है; पहला जवाब मान्य।
- **Claude के सवाल**, विकल्प चुनकर या अपना जवाब लिखकर ("Other")।
- **अलर्ट** जब चैट खत्म हो या आपकी ज़रूरत हो: आवाज़ और नोटिफ़िकेशन; ntfy, Slack, Discord, Teams पर भी (quiet hours के साथ)।
- **ख़तरनाक कमांड से सुरक्षा** और **secret अलार्म**: auto mode में भी पहले पूछता है, कारण लाल रंग में।
- **टास्क Undo**: git प्रोजेक्ट में हर संदेश पर फ़ाइलें `refs/mirror/snapshots` में सहेजी जाती हैं (HEAD, branches और staging को छुआ नहीं जाता)।
- **साप्ताहिक उपयोग बार** (`/usage` वाला ही आँकड़ा), 5 घंटे की विंडो, लागत का अनुमान।
- **लोकल वॉइस इनपुट** (Parakeet / Whisper, कुछ भी क्लाउड पर नहीं जाता)।
- **9 भाषाओं में इंटरफ़ेस**, हिन्दी सहित। आपके और Claude के अपने शब्द कभी अनुवाद नहीं होते।

## निजता और सुरक्षा

सब कुछ आपके कंप्यूटर पर रहता है। सर्वर सिर्फ़ `127.0.0.1` पर सुनता है, हर अनुरोध के लिए हर बार बदलने वाली random key चाहिए, और दूसरी वेब पेजों के अनुरोध ठुकरा दिए जाते हैं। कंप्यूटर से बाहर सिर्फ़ वही जाता है जो आप खुद चालू करें: Wi-Fi पर फ़ोन, अलर्ट और उपयोग बार (`api.anthropic.com` से पूछता है)।

## लाइसेंस

निजी उपयोग, सीखने, शोध और गैर-लाभकारी संस्थाओं के लिए [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) के तहत मुफ़्त (source code उपलब्ध है, पर यह open source लाइसेंस नहीं है)। बेचने या किसी commercial product में इस्तेमाल के लिए अलग लाइसेंस चाहिए।

Mirror for Claude एक स्वतंत्र प्रोजेक्ट है, Anthropic द्वारा बनाया या समर्थित नहीं।
