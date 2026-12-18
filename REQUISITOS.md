# Ponte – chat do Cartão da loja

A **Ponte** é o chat interno da equipe do cartão da loja: conversa em tempo real entre o **atendimento** e a **análise**, com **pedidos de análise** que seguem numa fila.

## 1. Contexto

| Item | Decisão |
|---|---|
| Usuários | Equipe do cartão: atendimento, análise e supervisão. Até 15 pessoas, 1 loja |
| Acesso | Só pela rede interna, no navegador (computador ou celular no Wi-Fi da loja) |
| Servidor | SEU-SERVIDOR, Node.js + PostgreSQL, serviço NSSM |
| Porta | 4100 |
| Login | Usuário e senha próprios, cadastrados por um admin |

## 2. Perfis

| Perfil | Quem é | Pode |
|---|---|---|
| **admin** | TI | Tudo: usuários, grupos, pedidos, ver todos os pedidos |
| **supervisor** | Supervisora do cartão | Igual ao admin, só não cria nem altera outro admin |
| **analise** | Analistas de crédito | Conversar, ver todos os pedidos, assumir e decidir pedidos |
| **atendimento** | Atendentes | Conversar, abrir pedidos e acompanhar só os próprios pedidos |

## 3. Requisitos funcionais

### RF01 – Login
- Entrar com usuário e senha. Senha com no mínimo 8 caracteres, guardada com bcrypt.
- No primeiro acesso, ou depois que o admin resetar a senha, a pessoa é obrigada a trocá-la.
- Limite de 10 tentativas de login a cada 15 minutos por IP.
- Usuário desativado perde o acesso na hora, inclusive com o chat já aberto.

### RF02 – Conversas individuais
- Qualquer usuário pode iniciar uma conversa com outro usuário ativo.
- Existe só uma conversa por par de pessoas.

### RF03 – Grupos
- Admin e supervisora criam grupos, dão nome e escolhem os membros. Exemplos: "Cartão – Geral", "Análise".
- Só os membros veem o grupo.

### RF04 – Mensagens em tempo real
- Texto de até 4.000 caracteres, entregue na hora (WebSocket).
- Mostra "fulana está digitando…".
- Histórico carregado aos poucos, rolando para cima.

### RF05 – Arquivos e imagens
- Anexar com o botão de clipe, arrastando para a tela ou colando um print (Ctrl+V).
- Tipos aceitos: imagens (JPG, PNG, WEBP, GIF), PDF, Word, Excel e TXT. Até 10 MB por arquivo.
- As imagens aparecem em miniatura na conversa. Os outros arquivos aparecem como link para baixar.
- Só quem tem acesso à conversa consegue abrir o arquivo.

### RF06 – Online, lido e notificações
- Bolinha verde em quem está com o chat aberto.
- Contador de mensagens não lidas em cada conversa e no título da aba.
- Na conversa individual, ✓✓ quando a outra pessoa leu.
- Notificação do Windows/navegador e um som curto quando chega mensagem e a conversa não está aberta.

### RF07 – Pedidos de análise
- O atendimento abre um pedido com: nome do cliente, CPF (com validação), telefone, tipo (Novo cartão, Aumento de limite, Desbloqueio, Segunda via, Outros) e observação.
- O pedido cai na fila da análise e tem conversa própria, onde se anexam documentos e se tiram dúvidas.
- Status: **Aguardando → Em análise → Pendente (falta documento) → Aprovado / Recusado**.
- A analista "assume" o pedido, e o nome dela fica registrado.
- Toda mudança de status gera uma mensagem automática na conversa do pedido, e quem abriu o pedido é avisado.
- Filtros por status e busca por nome ou CPF.
- Atendimento vê só os pedidos que abriu. Análise, supervisora e TI veem todos.

### RF08 – Administração
- Criar usuário (nome, login, perfil, senha provisória), mudar perfil, resetar senha e desativar/reativar.
- Criar grupos e mudar os membros.

## 4. Requisitos não funcionais

| Código | Requisito |
|---|---|
| RNF01 – LGPD | Anexos (documentos de clientes) são **apagados automaticamente depois de 90 dias**. A mensagem fica com o aviso "anexo removido". Textos e dados dos pedidos ficam guardados. |
| RNF02 – Segurança | Cookie httpOnly + SameSite, CSP (helmet), cabeçalho anti-CSRF nas alterações, arquivos fora da pasta pública e checagem de permissão em cada download. |
| RNF03 – Auditoria | Logins, criação e alteração de usuários e mudanças de status de pedido ficam registrados (`audit_log`). |
| RNF04 – Desempenho | Feito para 15 usuários simultâneos com folga. Mensagem entregue em menos de 1 segundo na rede interna. |
| RNF05 – Navegadores | Chrome e Edge atuais, no computador e no celular (layout responsivo). |
| RNF06 – Implantação | Sem internet no servidor: o pacote leva o `node_modules`. Sem etapa de build no frontend. |
| RNF07 – Backup | `pg_dump` diário + cópia da pasta `uploads`. |

## 5. Fora do escopo da v1
- Acesso pela internet e app de celular.
- Login com Active Directory ou Consinco.
- Integração automática com o sistema do cartão (consultar limite, aprovar direto).
- Editar ou apagar mensagem enviada.
- Chamada de voz e vídeo.

## 6. Arquitetura

```
Navegador (HTML/CSS/JS puro)
   │  REST /api/*      (login, conversas, mensagens, pedidos, admin, arquivos)
   │  Socket.IO        (mensagem nova, digitando, online, lido, pedido alterado)
   ▼
Node.js + Express 5 + Socket.IO   ── uploads/ (anexos, nome aleatório)
   ▼
PostgreSQL  (users, conversations, conversation_members, conversation_reads,
             messages, attachments, pedidos, audit_log, schema_migrations)
```

Uma rotina interna roda a cada 6 horas e apaga os anexos com mais de 90 dias.
