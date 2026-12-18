# Ponte

**Chat interno em tempo real entre o atendimento e a análise de crédito de um cartão de loja, com fila de pedidos de análise.**

O atendente está no balcão com o cliente; a analista está em outra sala. Na Ponte, o atendente abre um pedido (novo cartão, aumento de limite, desbloqueio…), ele cai na fila da análise com uma conversa própria, e a decisão volta na hora para o balcão. Sem WhatsApp pessoal, sem papel, com histórico.

![Tela de pedidos no computador](docs/img/desktop-claro.png)

## O que faz

- **Pedidos de análise com fila e status:** Aguardando → Em análise → Pendente (falta documento) → Aprovado / Recusado. Cada pedido tem a sua conversa, com o histórico de quem abriu, quem assumiu e cada mudança de status.
- **Chat em tempo real:** conversas individuais e grupos, "digitando…", quem está online, lido (✓✓) e contador de não lidas.
- **Anexos:** clipe, arrastar ou colar print (Ctrl+V). Imagens em miniatura, até 10 MB. Só quem participa da conversa abre o arquivo.
- **Privacidade (LGPD):** os anexos são apagados sozinhos depois de 90 dias (configurável). CPF validado e mostrado só para quem pode ver o pedido.
- **Perfis:** admin, supervisão, análise e atendimento. O atendimento vê só os próprios pedidos; a análise vê a fila toda.
- **Notificação na área de trabalho** e som quando chega mensagem com a conversa fechada.
- **Funciona no celular:** a mesma página se adapta à tela pequena.
- **8 temas** que cada pessoa escolhe no menu: claro, escuro, pastas, carimbo, linha, mapa, painel e elenco.

<table>
  <tr>
    <td><img src="docs/img/celular-lista.png" alt="Fila de pedidos no celular" width="260"></td>
    <td><img src="docs/img/celular-pedido.png" alt="Pedido aberto no celular" width="260"></td>
  </tr>
</table>

### Temas

| Escuro | Pastas |
|---|---|
| ![Tema escuro](docs/img/desktop-escuro.png) | ![Tema pastas](docs/img/tema-pastas.png) |
| **Painel** | **Mapa** |
| ![Tema painel](docs/img/tema-painel.png) | ![Tema mapa](docs/img/tema-mapa.png) |

> Os nomes, CPFs e telefones das capturas são fictícios.

## Tecnologia

Node.js 20+ · Express 5 · Socket.IO · PostgreSQL · HTML, CSS e JavaScript puros, sem etapa de build.

Feita para rodar na rede interna de uma loja, para até umas 15 pessoas, num servidor Windows. Login com senha (bcrypt) e cookie de sessão httpOnly, limite de tentativas de login e política de conteúdo (CSP) restrita.

## Rodar localmente

Precisa de Node.js 20+ e de um PostgreSQL.

```powershell
npm install
copy .env.example .env      # ajuste DATABASE_URL e JWT_SECRET
npm run create-admin -- ti "Equipe TI" SenhaProvisoria1
npm start                   # http://localhost:4100
```

As migrações rodam sozinhas ao iniciar. Depois:

1. Entre com o admin criado e troque a senha.
2. Menu do avatar → **Administração** → crie as pessoas (cada uma troca a senha provisória no primeiro acesso).
3. Na aba **Grupos**, crie por exemplo "Cartão – Geral" com todo mundo.
4. Cada pessoa clica em **Ativar notificações** na primeira vez.

## Testes

Precisam de um banco PostgreSQL cujo nome tenha "test" (o schema dele é apagado a cada execução):

```powershell
$env:TEST_DATABASE_URL="postgres://postgres:senha@localhost:5432/chat_cartao_test"; npm test
```

## Instalar num servidor Windows

1. **Gerar o pacote** (com o banco de teste no ar):
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\gerar-pacote.ps1
   ```
   Confere a sintaxe, roda os testes, monta o `node_modules` só de produção e gera `pacotes\Ponte-v<versão>-<data>.zip`.
2. **No servidor:** extraia o zip fora de `C:\sistemas\Ponte`, abra o PowerShell **como Administrador** na pasta extraída e rode:
   ```powershell
   powershell -ExecutionPolicy Bypass -File instalar-servidor.ps1
   ```
   - Na primeira vez: pede a senha do `postgres`, cria o banco `ponte` e o usuário `ponte_app`, gera o `.env` com segredo aleatório e cria o admin, mostrando a senha provisória só na tela.
   - Nas atualizações: o mesmo comando. Faz backup da pasta e do banco, mantém `.env` e anexos, aplica as migrações e volta para a versão anterior sozinho se o sistema não responder.
   - Instala como serviço do Windows (NSSM), libera a porta no firewall e agenda um backup diário (banco + anexos, 30 dias).
3. Acesse `http://SEU-SERVIDOR:4100`.
4. **Notificações:** Chrome e Edge só mostram notificação em sites https. Em cada computador da equipe, rode como Administrador `deploy\liberar-notificacoes.ps1`, que libera só o endereço da Ponte (`-Remover` desfaz).

## Estrutura

| Caminho | O que é |
|---|---|
| `src/index.js` | Sobe o servidor (HTTP + Socket.IO + rotina de retenção) |
| `src/routes/` | API: `auth`, `users`, `conversations` (mensagens, arquivos, grupos), `pedidos` |
| `src/access.js` | Quem vê cada conversa e cada pedido |
| `src/retention.js` | Apaga anexos com mais de `RETENTION_DAYS` dias, a cada 6 horas |
| `migrations/` | SQL versionado |
| `public/` | Interface web |
| `deploy/` | Pacote, instalador, backup e liberação de notificações |
| `REQUISITOS.md` | Requisitos completos |
| `DESIGN.md` | Sistema visual e temas |

## Licença

[MIT](LICENSE)
