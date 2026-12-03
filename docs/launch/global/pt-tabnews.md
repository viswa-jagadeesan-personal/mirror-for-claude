# TabNews (pt-BR): Pitch

Notas (apagar antes de publicar):
- Regra do TabNews: publicação sobre projeto em que você está envolvido leva **"Pitch:"** no início do título.
- A comunidade valoriza o lado técnico ("como foi feito"); sem link de afiliado.
- Não escrever "código aberto" / "open source": a licença é PolyForm Noncommercial (código-fonte disponível, grátis para uso pessoal).

---

**Título:** Pitch: Mirror for Claude (beta), veja todas as sessões do Claude Code ao vivo e aprove comandos de uma janelinha, do terminal ou do celular

Eu costumo deixar várias sessões do Claude Code rodando ao mesmo tempo. O problema: uma fica dez minutos parada em "Posso executar este comando?", outra já terminou faz tempo, outra bateu no limite de uso, e eu só descubro quando troco de janela.

Por isso fiz o **Mirror for Claude** (ainda em **beta**).

## O que ele faz

- Mostra todas as sessões do Claude Code (terminal, VS Code, Cursor, Windsurf, JetBrains) numa janela só, com status ao vivo; quem está esperando sua aprovação fica no topo.
- Responde com uma tecla: `a` permitir, `A` sempre permitir, `d` negar, `1`-`9` para as perguntas do Claude. O editor continua perguntando normalmente; vale a primeira resposta.
- Cada passo com o comando e a saída, blocos de código, marcas de concluído e falhou.
- Quatro "players": janela sempre por cima (Windows), janela de app no navegador (macOS, Linux), terminal e celular (QR code no Wi-Fi, app Android).
- Som e notificação quando uma sessão termina ou precisa de você.
- Guarda contra comandos perigosos (`rm -rf`, `git push --force`, `git reset --hard`, mexer em `.env` ou chaves): pergunta antes, mesmo no modo auto.
- Desfazer uma tarefa: em projetos git, os arquivos são salvos em `refs/mirror/snapshots` a cada mensagem (HEAD, branches e staging não são tocados).
- Barra de uso semanal (o mesmo número do `/usage`) e entrada de voz local (Parakeet / Whisper).
- Interface em 9 idiomas, incluindo português.

## Como funciona por dentro

- **Leitura, não scraping:** o Claude Code grava cada sessão em JSONL em `~/.claude/projects`. Um scanner segue só as linhas novas com `fs.watch` e mantém a lista de sessões e o estado de cada uma.
- **Resposta via hooks:** antes de pedir permissão, o Claude Code roda o hook `PermissionRequest`. O hook grava o pedido numa pasta-ponte e espera; o player grava a resposta e o hook a devolve ao Claude Code. Sem player aberto, o hook não faz nada e tudo funciona como antes.
- **Zero dependências:** o hook roda a cada pedido, então precisa iniciar rápido. Tudo em Node 18 puro, até o gerador de QR code e o zip.
- **Privacidade:** o servidor escuta só em `127.0.0.1`, com chave aleatória a cada início. Nada sai do computador a menos que você ligue (celular no Wi-Fi, alertas, barra de uso).

## Instalar

Precisa de Node.js 18+. Baixe o zip, descompacte e dê dois cliques em `Install.cmd` (Windows) / `Install.command` (macOS) ou rode `./install.sh` (Linux). Extensão para VS Code / Cursor: `viswa-jagadeesan.claude-mini-player`. Também dá para instalar como plugin do Claude Code.

- GitHub: https://github.com/viswa-jagadeesan-personal/mirror-for-claude
- Site: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/

Grátis para uso pessoal (PolyForm Noncommercial 1.0.0). Projeto independente, sem ligação com a Anthropic. Feedback e bugs são muito bem-vindos nas Issues!
