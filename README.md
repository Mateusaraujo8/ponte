# Ponte – chat do Cartão da loja

A **Ponte** é o chat interno da equipe do cartão (atendimento ↔ análise) com pedidos de análise. Requisitos em [REQUISITOS.md](REQUISITOS.md).

**Stack:** Node.js 20+ · Express 5 · Socket.IO · PostgreSQL · HTML/CSS/JS puro (sem build).

## Rodar
```powershell
npm install
copy .env.example .env      # ajuste DATABASE_URL e JWT_SECRET
npm run create-admin -- ti "Equipe TI" SenhaProvisoria1
npm start                   # http://localhost:4100
```
As migrações rodam sozinhas ao iniciar (`npm run migrate` roda só elas).

## Primeiro uso
1. Entre com o admin criado e troque a senha.
2. Menu do avatar → **Administração** → crie as pessoas (cada uma troca a senha provisória no 1º acesso).
3. Na aba **Grupos**, crie por exemplo "Cartão – Geral" com todo mundo.
4. Cada pessoa clica em **Ativar notificações** na primeira vez.

## Testes
Precisa de um PostgreSQL com um banco cujo nome tenha "test" (o schema é apagado):
```powershell
$env:TEST_DATABASE_URL="postgres://postgres:senha@localhost:5432/chat_cartao_test"; npm test
```

## Instalar no servidor
1. **Gerar o pacote** (aqui, com o PostgreSQL de teste no ar na porta 55432 ou `TEST_DATABASE_URL` definido):
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\gerar-pacote.ps1
   ```
   Confere sintaxe, roda os testes, monta o `node_modules` só de produção e gera `pacotes\Ponte-v<versão>-<data>.zip`.
2. **No servidor** (SEU-SERVIDOR): extrair o zip **fora** de `C:\sistemas\Ponte` (ex.: Downloads), abrir o PowerShell
   **como Administrador**, entrar na pasta `Ponte` extraída e rodar:
   ```powershell
   powershell -ExecutionPolicy Bypass -File instalar-servidor.ps1
   ```
   - 1ª vez: pede a senha do `postgres`, cria o banco `ponte` + usuário `ponte_app`, gera o `.env`
     (com `JWT_SECRET` aleatório), cria o admin `admin.ti` e mostra a senha provisória só na tela.
   - Atualização: mesmo comando. Faz backup da pasta (com os anexos) e `pg_dump` em `C:\sistemas\Ponte-backup\<data>`,
     mantém `.env` e `uploads`, aplica migrações e volta a versão anterior sozinho se `/api/health` não responder.
   - Serviço NSSM `PonteCartao` (início atrasado, depois do PostgreSQL, reinício se cair, log em `logs\servico.log`),
     porta 4100 liberada no firewall, tarefa `PonteCartao-Backup` (diária às 02:45: `pg_dump` + espelho de `uploads`, 30 dias).
   - `.env` e `uploads` ficam legíveis só por Administradores e SYSTEM.
3. Acessar `http://SEU-SERVIDOR:4100`.
4. **Notificações na área de trabalho:** Chrome/Edge só mostram em https. Em cada máquina da equipe do cartão,
   PowerShell como Administrador: `powershell -ExecutionPolicy Bypass -File deploy\liberar-notificacoes.ps1`
   (política `OverrideSecurityRestrictionsOnInsecureOrigin` só para `http://SEU-SERVIDOR:4100`; `-Remover` desfaz).
   Fechar e abrir o navegador e clicar em "Ativar notificações". Sem isso, a tela avisa e o som/contador seguem funcionando.

## Estrutura
| Caminho | O que é |
|---|---|
| `src/index.js` | Sobe o servidor (HTTP + Socket.IO + rotina de retenção) |
| `src/routes/` | API: `auth`, `users` (+admin), `conversations` (mensagens, arquivos, grupos), `pedidos` |
| `src/access.js` | Quem vê cada conversa/pedido |
| `src/retention.js` | Apaga anexos com mais de `RETENTION_DAYS` (LGPD) a cada 6 h |
| `migrations/` | SQL versionado (`schema_migrations`) |
| `public/` | Interface web |
| `uploads/` | Anexos (fora da pasta pública; incluir no backup) |
