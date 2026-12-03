<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Logo de Mirror for Claude"></p>

<h1 align="center">Mirror for Claude <sup>beta</sup></h1>

<p align="center">Mira cada chat de Claude Code en vivo y aprueba comandos o responde preguntas desde una ventanita, tu terminal o tu móvil. Sin dependencias, todo local, gratis para uso personal.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Web</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>Descargar</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>Contribuir</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | Español</p>

> Traducción del README en inglés; si algo no coincide, manda la versión inglesa.

### En 10 segundos

> **Deja de hacer Alt+Tab para ver qué hace Claude Code.** Cinco chats en marcha: uno espera tu *Permitir*, otro terminó hace diez minutos, otro llegó al límite de uso. Mirror for Claude los muestra todos en una ventanita (o en tu móvil) y respondes con una tecla.

| 👀 Todos los chats, en vivo | ✅ `A` permite, `D` deniega | 📱 Responde desde el móvil | 🛡️ Protección y deshacer | 💰 Barra de uso y límites |
|---|---|---|---|---|
| Lo más urgente primero, cada paso con su comando y salida | Vale la primera respuesta, editor o player | Código QR por Wi-Fi, o Permitir / Denegar en notificaciones | `rm -rf`, force-push y `.env` en rojo; devuelve los archivos de una tarea | Límite semanal, coste de la tarea, ventana de 5 horas |

Lee los propios registros de chat de Claude Code, así que lo sigue donde se ejecute: terminal, VS Code, Cursor, Windsurf, JetBrains o cualquier otro editor.

> **Beta:** el autor lo usa a diario y está probado en Windows, macOS y Linux, pero aún es joven. Avisa de cualquier cosa rara en [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues).

Funciona en **Windows, macOS y Linux**. Solo necesita **Node.js 18 o superior**.

![Mirror for Claude en acción](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## Instalación (doble clic)

1. [Descarga mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) y descomprímelo, o haz `git clone`.
2. Doble clic en el instalador de tu sistema:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

Comprueba lo que necesita (Node.js, Claude Code, un editor), ofrece Arreglar lo que falte, lo configura todo y abre el mejor player para tu ordenador. No hacen falta permisos de administrador. Deja la carpeta donde está (Claude Code la usa; si la mueves, ejecuta el instalador otra vez). Para quitarlo: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS) o `sh Uninstall.command` (Linux).

- **Windows** puede preguntar "¿Desea ejecutar este archivo?": elige **Ejecutar**.
- **macOS** puede decir que "no se puede abrir": ve a **Ajustes del Sistema > Privacidad y seguridad** y pulsa **Abrir igualmente**.

En el móvil: en el menú del player elige **Phone** y escanea el código.

La extensión del editor (botón **Mirror** en la barra de estado) está en el [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) y en [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium). También como plugin de Claude Code:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

Desde una terminal:

```sh
node setup.js            # instalar (node setup.js --check solo revisa)
node setup.js --uninstall
```

El instalador añade unos pequeños hooks al `settings.json` de Claude Code (conserva tus otros ajustes y hooks y guarda antes una copia; nunca toca un archivo con JSON roto). **Los hooks no hacen nada mientras no haya un player abierto**, así que Claude Code se comporta igual que antes cuando no lo usas.

## Abrir un player

| | Player de ventana (cualquier sistema) | Player de ventana de Windows | Player de terminal |
|---|---|---|---|
| Sistemas | Windows, macOS, Linux | Windows 10 y 11 | Windows, macOS, Linux |
| Iniciar | `node mirror_web.js` | botón **Mirror** en VS Code | `node mirror.js` |
| Aspecto | ventana de app pequeña (Chrome, Edge, Brave, Chromium) | ventana siempre visible | tu terminal |

## Qué hace

- **Todos los chats a la vez**, lo más urgente primero, con etiqueta: Approval, Processing, Compacting, Done, Waiting, Idle.
- **Permitir / Permitir siempre / Denegar**. El editor o la terminal siguen preguntando; gana la primera respuesta.
- **Preguntas de Claude**, con opción múltiple o tu propia respuesta ("Other").
- **La conversación** como en el panel de Claude: mensajes, respuestas (bloques de código con botón de copiar), cada paso con comando y salida.
- **Avisos** cuando un chat termina o te necesita: sonido y notificación de escritorio; también a ntfy, Slack, Discord, Teams (con horas de silencio).
- **Protección contra peligros** y **alarma de secretos**: pregunta antes, incluso en modo auto, y muestra el motivo en rojo.
- **Deshacer una tarea**: en proyectos git, los archivos se guardan en `refs/mirror/snapshots` cada vez que envías un mensaje (HEAD, ramas, staging y archivos ignorados no se tocan).
- **Barra de uso semanal** (el mismo número que `/usage`), ventana de 5 horas, coste estimado.
- **Dictado por voz local** (Parakeet / Whisper, nada va a la nube).
- **Interfaz en 9 idiomas**, incluido el español. Tus palabras y las de Claude nunca se traducen.

### Teclas

Player de ventana: `a` permitir, `A` permitir siempre, `d` denegar, `1`-`9` elegir respuesta, `Enter` enviar, `Esc` cancelar pregunta, `n` seguir el chat más nuevo, `l` lista de chats, `s` sonido, `t` tema, `m` vista mínima.

## Privacidad y seguridad

Todo se queda en tu ordenador. El servidor solo escucha en `127.0.0.1`, cada petición necesita una clave aleatoria que cambia en cada inicio, y se rechazan las peticiones de otras páginas web. Solo sale del ordenador lo que tú actives: móvil por Wi-Fi, avisos y la barra de uso (consulta `api.anthropic.com`).

## Licencia

Gratis para uso personal, aprendizaje, investigación y organizaciones sin ánimo de lucro bajo la [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) (código fuente disponible; no es una licencia de código abierto). Venderlo o usarlo en un producto comercial requiere otra licencia. El nombre, el logo y el diseño están reservados ([NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)).

Mirror for Claude es un proyecto independiente, no creado ni respaldado por Anthropic.
