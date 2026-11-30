<div align="center">
  <h1>Agentic Inbox</h1>
  <p><em>Cliente de e-mail auto-hospedado com servidor MCP, rodando inteiramente no Cloudflare Workers</em></p>
</div>

O Agentic Inbox permite enviar, receber e organizar e-mails por uma interface web moderna (tema escuro, em português), usando a sua própria conta Cloudflare. Os e-mails chegam pelo [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/), cada caixa fica isolada em um [Durable Object](https://developers.cloudflare.com/durable-objects/) com SQLite, e os anexos ficam no [R2](https://developers.cloudflare.com/r2/).

Ferramentas de IA (Claude Code, Cursor etc.) podem operar as caixas pelo **servidor MCP** em `/mcp`.

## Recursos

- **Cliente de e-mail completo**: conversas, pastas, busca com filtros (em português e inglês), estrelas, arquivamento e lixeira.
- **Editor avançado**: modo visual (títulos, cores, realce, alinhamento, listas, citações, código, links, imagens por URL) e **modo HTML** com destaque de sintaxe, pré-visualização ao vivo (desktop/celular, claro/escuro) e modelo responsivo. Anexos por clique ou arrastar e soltar.
- **Confirmação de entrega**: cada envio registra se o Cloudflare Email Service aceitou a mensagem, ou o erro (em português) quando falha.
- **Confirmação de abertura**: pixel de rastreamento opcional, com contagem de aberturas, cliente de e-mail e país, e filtragem de robôs/pré-carregamento.
- **Notificações no celular via [Gotify](https://gotify.net)**: novo e-mail, abertura de e-mail rastreado e falhas de envio. Tocar na notificação abre o e-mail no app.
- **Mensagens adaptadas ao tema escuro**, com botão para ver a versão original (clara).
- **Assinatura** com editor visual.
- **Servidor MCP** com 14 ferramentas (ler, buscar, rascunhar, enviar, consultar rastreamento, mover etc.).

## Configuração

1. **Publique na Cloudflare** (`npm run deploy`). Defina a variável `DOMAINS` no `wrangler.jsonc` com o seu domínio.
2. **Cloudflare Access**: ative o [Access em um clique](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/) no Worker e defina os secrets `POLICY_AUD` e `TEAM_DOMAIN`.
3. **Libere o rastreamento de abertura**: o pixel em `/t/*` é acessado pelo cliente de e-mail do destinatário, então ele precisa ficar **fora** do Access. Em Zero Trust → Access → Aplicações, crie uma aplicação para `seu-dominio/t/*` com uma política de ação **Bypass** para "Everyone". Use o botão *Testar acesso público* em Configurações para conferir.
4. **Email Routing**: crie uma regra catch-all no domínio encaminhando para este Worker.
5. **Email Service**: habilite o envio (binding `send_email`). Veja a [documentação](https://developers.cloudflare.com/email-service/).
6. **Crie uma caixa** pela interface (ex.: `contato@seudominio.com`).
7. **Notificações (opcional)**: em Configurações, informe o servidor Gotify e um token de aplicativo e clique em *Enviar notificação de teste*. Salve as configurações para gravar também a URL pública (usada nos links das notificações e no pixel).

### Conectar um cliente MCP

```bash
claude mcp add --transport http agentic-inbox https://seu-dominio/mcp
```

O `/mcp` fica atrás do Cloudflare Access: use um [token de serviço](https://developers.cloudflare.com/cloudflare-one/identity/service-tokens/) (cabeçalhos `CF-Access-Client-Id` e `CF-Access-Client-Secret`). Quem passa pela política do Access pode operar em **qualquer** caixa: o Access é a única fronteira de confiança.

## Limitações conhecidas

- **Recibo de leitura (MDN)**: o Cloudflare Email Service só aceita uma lista fechada de cabeçalhos e rejeita `Disposition-Notification-To`, então a confirmação de leitura padrão não é possível. A abertura é detectada apenas pelo pixel.
- **Pixel de abertura**: clientes que bloqueiam imagens não registram abertura. O proxy do Gmail conta a primeira abertura, e o Apple Mail (Proteção de Privacidade) pode pré-carregar a imagem. Aberturas nos primeiros 10 segundos após o envio, ou vindas de robôs, ficam registradas mas não contam.
- **Entrega**: "aceito para entrega" significa que o Email Service aceitou a mensagem. Não existe webhook de entrega final ou de devolução.
- **Rascunhos** não guardam anexos.

## Desenvolvimento

```bash
npm install
npm run dev
```

O `send_email` usa binding remoto, então o `npm run dev` exige `wrangler login`.

## Atualizando de versões anteriores

Esta versão remove o agente de IA embutido (Durable Object `EmailAgent`, Workers AI e o painel de chat). A migração `v4` do `wrangler.jsonc` apaga a classe `EmailAgent` e, com ela, o histórico de conversas do agente. Os e-mails não são afetados. O prompt de sistema salvo por caixa é ignorado e some na próxima vez que você salvar as configurações.

## Arquitetura

```
┌──────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  Navegador   │────>│  Worker (Hono)   │────>│  MailboxDO      │
│  React SPA   │     │  API + SSR       │     │  SQLite + R2    │
└──────────────┘     │                  │     └─────────────────┘
                     │  /mcp ───────────┼────>┌─────────────────┐
  Clientes MCP ─────>│                  │     │  EmailMCP DO    │
                     │  /t/* (público) ─┼──┐  └─────────────────┘
  Pixel de abertura >│                  │  │
                     └────────┬─────────┘  └─> registra abertura
                              └──────────────> Gotify (notificações)
```

## Licença

Apache 2.0, veja [LICENSE](LICENSE).
