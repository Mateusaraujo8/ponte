# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Equipe do cartão de loja (até ~15 pessoas, 1 loja):
- **Atendimento** (balcão): abre pedidos de análise de crédito para o cliente que está na loja e conversa com a análise.
- **Análise**: pega os pedidos da fila, pede documentos, aprova ou recusa.
- **Supervisora do cartão** e **TI**: administram usuários e grupos.
Uso principal no computador do balcão, ao longo do expediente, com a Ponte aberta o dia todo; o celular é exceção.
A tela fica virada para a equipe: o cliente não costuma ver a tela.

## Product Purpose
Substituir conversas soltas (WhatsApp, telefone) por um canal interno da equipe do cartão, com os pedidos de análise
numa fila com status (Aguardando, Em análise, Pendente, Aprovado, Recusado). Sucesso: o cliente no balcão espera
menos, nenhum pedido se perde e cada decisão fica registrada.

## Positioning
Não é um chat genérico: cada pedido de análise é uma conversa com cliente, CPF, tipo e status, ligando o balcão à
mesa de análise ("Ponte"). Feito para a rotina do cartão da loja, roda no servidor interno da loja.

## Operating Context
- O que a pessoa vê primeiro depende do papel: a **análise** começa pela fila de pedidos; o **atendimento**, pelas conversas.
- Anexos (fotos de documentos, PDFs) circulam o dia todo; ficam 90 dias e são apagados (LGPD).
- Notificações de mensagem e de mudança de status são essenciais (som, contador na aba, aviso na área de trabalho).
- Rede interna, `http://SEU-SERVIDOR:4100`, Chrome/Edge no Windows.

## Capabilities and Constraints
- Conversa individual e grupos; envio de arquivos/imagens (colar, arrastar); online/visto por último; digitando; confirmação de leitura.
- Pedidos: criar (cliente, CPF, telefone, tipo, observação), mudar status com motivo, mensagens de sistema na conversa.
- Administração de usuários (papéis admin, supervisor, analise, atendimento) e grupos.
- Técnico: HTML/CSS/JS puro sem build, servido pelo Express; CSP estrita (`'self'` apenas: sem script/estilo inline,
  sem fontes ou recursos externos — tudo precisa ser servido localmente).
- Português do Brasil.

## Brand Commitments
- Nome: **Ponte** (escolhido pelo usuário), subtítulo "Cartão · Sua Loja".
- Não há logo nem cores oficiais da loja fornecidos: não imitar a marca da rede.
- O usuário pediu que a interface não pareça "feita por IA" (azul genérico, ícone de balão, cartões iguais) e quer animações sutis.

## Evidence on Hand
Nenhum depoimento, métrica ou material de marca. Dados de demonstração locais apenas para teste.

## Product Principles
1. O pedido é o centro: status e próximo passo sempre visíveis sem abrir nada.
2. Ferramenta de expediente: densa, legível o dia inteiro, rápida de escanear.
3. Nada se perde: o que mudou desde a última olhada precisa saltar aos olhos.
4. Discreta com dados de cliente (LGPD), mesmo com a tela virada para a equipe.

## Accessibility & Inclusion
WCAG AA de contraste; respeitar "reduzir movimento" do Windows nas animações.
