<p align="center"><img src="https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/web_assets/logo-256.png" width="96" height="96" alt="Logo do Mirror for Claude"></p>

<h1 align="center">Mirror for Claude <sup>beta</sup></h1>

<p align="center">Veja cada chat do Claude Code ao vivo e aprove comandos ou responda perguntas numa janelinha, no terminal ou no celular. Zero dependências, tudo local, grátis para uso pessoal.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Site</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>Baixar</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/CONTRIBUTING.md"><b>Contribuir</b></a></p>

<p align="center"><a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/README.md">English</a> | Português</p>

> Tradução do README em inglês; em caso de diferença, vale a versão em inglês.

### Em 10 segundos

> **Pare de dar Alt+Tab para ver o Claude Code.** Cinco chats rodando: um esperando seu *Permitir*, um terminou há dez minutos, um bateu no limite de uso. O Mirror for Claude mostra todos numa janelinha (ou no celular) e você responde com uma tecla.

| 👀 Todos os chats, ao vivo | ✅ `A` permite, `D` nega | 📱 Responda pelo celular | 🛡️ Proteção e desfazer | 💰 Barra de uso e limites |
|---|---|---|---|---|
| O mais urgente primeiro, cada passo com comando e saída | Vale a primeira resposta, editor ou player | QR code no Wi-Fi, ou Permitir / Negar nas notificações | `rm -rf`, force-push e `.env` em vermelho; volte os arquivos de uma tarefa | Limite semanal, custo da tarefa, janela de 5 horas |

Ele lê os próprios registros de chat do Claude Code, então acompanha o Claude onde quer que ele rode: terminal, VS Code, Cursor, Windsurf, JetBrains ou qualquer outro editor.

> **Beta:** o autor usa todo dia e testou no Windows, macOS e Linux, mas ainda é novo. Relate qualquer coisa estranha nas [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues).

Roda no **Windows, macOS e Linux**. Só precisa do **Node.js 18 ou mais novo**.

![Mirror for Claude em ação](https://raw.githubusercontent.com/viswa-jagadeesan-personal/mirror-for-claude/main/docs/player-demo.gif)

## Instalação (dois cliques)

1. [Baixe o mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) e descompacte, ou faça `git clone`.
2. Dê dois cliques no instalador do seu sistema:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

Ele confere o que precisa (Node.js, Claude Code, um editor), oferece Corrigir o que faltar, configura tudo e abre o melhor player para o seu computador. Não precisa de administrador. Deixe a pasta onde está (o Claude Code usa; se mover, rode o instalador de novo). Para remover: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS) ou `sh Uninstall.command` (Linux).

- **Windows** pode perguntar "Deseja executar este arquivo?": escolha **Executar**.
- **macOS** pode dizer que o arquivo "não pode ser aberto": vá em **Ajustes do Sistema > Privacidade e Segurança** e clique em **Abrir Mesmo Assim**.

No celular: no menu do player escolha **Phone** e escaneie o código.

A extensão do editor (botão **Mirror** na barra de status) está no [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) e no [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium). Também como plugin do Claude Code:

```text
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

Pelo terminal:

```sh
node setup.js            # instalar (node setup.js --check só confere)
node setup.js --uninstall
```

O instalador adiciona alguns hooks pequenos ao `settings.json` do Claude Code (mantém suas outras configurações e hooks e faz backup antes; nunca mexe num arquivo com JSON quebrado). **Os hooks não fazem nada enquanto nenhum player estiver aberto**, então o Claude Code funciona exatamente como antes quando você não está usando.

## Abrir um player

| | Player de janela (qualquer sistema) | Player de janela do Windows | Player de terminal |
|---|---|---|---|
| Sistemas | Windows, macOS, Linux | Windows 10 e 11 | Windows, macOS, Linux |
| Iniciar | `node mirror_web.js` | botão **Mirror** no VS Code | `node mirror.js` |
| Aparência | janela de app pequena (Chrome, Edge, Brave, Chromium) | janela sempre por cima | seu terminal |

## O que ele faz

- **Todos os chats de uma vez**, o mais urgente primeiro, com etiqueta: Approval, Processing, Compacting, Done, Waiting, Idle.
- **Permitir / Sempre permitir / Negar**. O editor ou terminal continua perguntando; vale a primeira resposta.
- **Perguntas do Claude**, múltipla escolha ou sua própria resposta ("Other").
- **A conversa** como no painel do Claude: mensagens, respostas (blocos de código com botão de copiar), cada passo com comando e saída.
- **Alertas** quando um chat termina ou precisa de você: som e notificação; também para ntfy, Slack, Discord, Teams (com horário de silêncio).
- **Proteção contra comandos perigosos** e **alarme de segredos**: pergunta antes, mesmo no modo auto, e mostra o motivo em vermelho.
- **Desfazer uma tarefa**: em projetos git, os arquivos são salvos em `refs/mirror/snapshots` a cada mensagem (HEAD, branches, staging e arquivos ignorados não são tocados).
- **Barra de uso semanal** (o mesmo número do `/usage`), janela de 5 horas, custo estimado.
- **Ditado por voz local** (Parakeet / Whisper, nada vai para a nuvem).
- **Interface em 9 idiomas**, incluindo português. As suas palavras e as do Claude nunca são traduzidas.

### Teclas

Player de janela: `a` permitir, `A` sempre permitir, `d` negar, `1`-`9` escolher resposta, `Enter` enviar, `Esc` cancelar pergunta, `n` seguir o chat mais novo, `l` lista de chats, `s` som, `t` tema, `m` visão mínima.

## Privacidade e segurança

Tudo fica no seu computador. O servidor só escuta em `127.0.0.1`, cada pedido precisa de uma chave aleatória que muda a cada início, e pedidos de outras páginas são recusados. Só sai do computador o que você ligar: celular pelo Wi-Fi, alertas e a barra de uso (consulta `api.anthropic.com`).

## Licença

Grátis para uso pessoal, estudo, pesquisa e organizações sem fins lucrativos sob a [PolyForm Noncommercial License 1.0.0](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/LICENSE) (código-fonte disponível; não é uma licença de código aberto). Vender ou usar num produto comercial exige outra licença. Nome, logo e design são reservados ([NOTICE.md](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/main/NOTICE.md)).

O Mirror for Claude é um projeto independente, não feito nem endossado pela Anthropic.
