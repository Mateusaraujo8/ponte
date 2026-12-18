---
name: Ponte
description: Chat interno do cartão da loja; cada pedido de análise é um cartão de embarque e a fila é o painel do portão.
colors:
  petrol: "#0e3b43"
  petrol-deep: "#0a2d33"
  petrol-ink: "#9fc4c4"
  petrol-soft: "#e3eeee"
  ground: "#eef0ee"
  panel: "#ffffff"
  ink: "#15191c"
  ink-2: "#3d4645"
  ink-3: "#56605f"
  line: "#dde2df"
  line-2: "#c9cfcc"
  perf: "#b3bbb8"
  signal: "#ff6b1a"
  signal-soft: "#fff1e8"
  signal-hover: "#ffe9db"
  hover: "#f6f8f7"
  status-aguardando: "#755700"
  status-em-analise: "#196a61"
  status-pendente: "#9a3f08"
  status-aprovado: "#286b35"
  status-recusado: "#a53124"
  status-aguardando-lit: "#f2cf5b"
  status-em-analise-lit: "#7fd1c6"
  status-pendente-lit: "#f4a66c"
  status-aprovado-lit: "#93d6a0"
  status-recusado-lit: "#ff9c8f"
  dark-bar: "#082227"
  dark-ground: "#0b1b1f"
  dark-panel: "#10262b"
  dark-ink: "#e3ecea"
  dark-accent: "#1d6b72"
typography:
  display:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 800
    lineHeight: 1.15
  wordmark:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 800
    letterSpacing: "0.16em"
  body:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.12em"
  status:
    fontFamily: "Schibsted Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    letterSpacing: "0.08em"
  mono:
    fontFamily: "Martian Mono, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 600
    fontFeature: "tnum"
rounded:
  tick: "2px"
  sm: "4px"
  md: "6px"
  lg: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "20px"
  xl: "24px"
components:
  button:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "38px"
  button-hover:
    backgroundColor: "{colors.ground}"
  button-primary:
    backgroundColor: "{colors.petrol}"
    textColor: "{colors.panel}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.petrol-deep}"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "9px 12px"
  badge-signal:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "3px"
    height: "18px"
  queue-row:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    padding: "11px 20px"
  queue-row-lit:
    backgroundColor: "{colors.signal-soft}"
  queue-row-current:
    backgroundColor: "{colors.petrol-soft}"
  pass-card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
  pass-gate:
    backgroundColor: "{colors.petrol}"
    textColor: "{colors.panel}"
    width: "172px"
  bubble:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "9px 13px 6px"
  bubble-mine:
    backgroundColor: "{colors.petrol}"
    textColor: "{colors.panel}"
    rounded: "{rounded.md}"
---

# Design System: Ponte

## Overview

**Creative North Star: "O Portão de Embarque"**

Cada pedido de análise é um cartão de embarque dividido em segmentos picotados (cliente, tipo, CPF, telefone, status), e a fila de pedidos é o painel do portão: uma tabela de colunas fixas lida de relance o dia todo. A barra superior petróleo é o teto do saguão; o chão é um cinza-esverdeado claro; os painéis são brancos, separados por linhas finas, nunca por sombras.

A densidade é de ferramenta de expediente: texto de 15px, linhas de 11px de respiro, números em mono tabular. O laranja é a única cor que grita, e só grita para dizer "isto mudou" ou "isto chegou". O status fala por um quadradinho de cor com rótulo em caixa alta, como o letreiro de um voo.

O sistema rejeita o chat genérico: lista com avatares redondos, balões azuis, cartões todos iguais, ícone de balão.

**Key Characteristics:**
- Barra petróleo, chão `ground`, painéis brancos com linhas de 1px.
- Picote tracejado (1px dashed `perf`) entre segmentos e em divisórias de cartão, menu e diálogo.
- Números, horas, CPF e contadores em Martian Mono tabular.
- Status = quadrado de 10px + rótulo em caixa alta.
- Laranja reservado ao sinal de novidade.
- Sem sombras; profundidade por cor de superfície.
- Movimento curto e com significado, desligado em "reduzir movimento".

## Colors

Petróleo e neutros frios-esverdeados fazem o trabalho; uma cor de sinal e cinco cores de status carregam informação.

### Primary
- **Petróleo do Saguão** (`petrol`): barra superior, segmento final do cartão (o "portão"), botão principal, balão das próprias mensagens, foco e links. `petrol-deep` é o hover e o pressionado.
- **Petróleo Lavado** (`petrol-soft`): linha da fila aberta no momento, fundo de avatar e de etiqueta de extensão de arquivo.
- **Tinta sobre Petróleo** (`petrol-ink`): texto secundário e rótulos dentro da barra e do portão.

### Secondary
- **Laranja de Chamada** (`signal`): contador das abas, etiqueta NOVO / MUDOU / MSG n na linha. `signal-soft` acende a linha inteira até ser aberta; `signal-hover` é o hover dela.

### Tertiary (status)
- **Aguardando** (`status-aguardando`), **Em análise** (`status-em-analise`), **Pendente** (`status-pendente`), **Aprovado** (`status-aprovado`), **Recusado** (`status-recusado`): cor do rótulo e do quadradinho sobre papel branco, todos com contraste AA. Sobre o petróleo do portão o quadradinho usa as versões claras `*-lit` e o rótulo fica branco.

### Neutral
- **Chão do Saguão** (`ground`): fundo da aplicação e hover de botão.
- **Papel** (`panel`): painéis, cartão, campos, balões alheios.
- **Tinta** (`ink`, `ink-2`, `ink-3`): texto principal, secundário e de apoio; `ink-3` mantém 4,5:1 sobre papel e chão. `ink` também marca o filtro segmentado ativo e a régua de 2px sob o cabeçalho da tabela.
- **Linhas** (`line`, `line-2`): divisórias de linha da fila e bordas de painel.
- **Picote** (`perf`): tracejado entre segmentos, borda de campo, barra de rolagem.

### Tema escuro
`:root[data-theme=dark]` mantém o mesmo petróleo "com as luzes do saguão apagadas": barra `dark-bar`, chão `dark-ground`, painéis `dark-panel`, tinta `dark-ink`, botão e balão próprio `dark-accent`. As cores de status passam para as versões claras; o foco vira verde-água claro (#7fd1c6).

### Temas opcionais
Seis temas de paleta e fonte (pastas, carimbo, linha, mapa, painel, elenco) redefinem as mesmas variáveis sobre o mesmo layout; ficam no menu do usuário e são salvos em `localStorage` (`ponte.theme`). Cada tema escolhe sua própria cor de sinal, sempre quente (âmbar, pêssego, amarelo de placa). Valores completos no sidecar.

### Named Rules
**The One Signal Rule.** O laranja (`signal`) só aparece onde algo mudou ou chegou e ainda não foi visto: contador, etiqueta e linha acesa. Nunca em botão, título, ícone ou decoração. Se nada mudou, a tela não tem laranja.

**The Two-Part Status Rule.** Status nunca é só cor: sempre quadrado + palavra em caixa alta.

## Typography

**Display/Body Font:** Schibsted Grotesk (com Segoe UI, system-ui)
**Mono Font:** Martian Mono (com Consolas)

**Character:** Uma grotesca firme e compacta para tudo o que se lê, e uma mono larga de painel eletrônico para tudo o que se confere (hora, CPF, telefone, contadores). Fontes servidas localmente (CSP `'self'`).

### Hierarchy
- **Display** (800, 22px, 1.15, -0.01em): títulos de painel e o nome do cliente no cartão.
- **Title** (800, 18px): nome da conversa no cabeçalho do chat.
- **Wordmark** (800, 18px, 0.16em): "PONTE" na barra.
- **Body** (400, 15px, 1.4; mensagens 1.45): texto corrido e campos. Nomes na fila em 700.
- **Label** (700, 11px, 0.12em, caixa alta): rótulos de campo, chaves dos segmentos do cartão, cabeçalhos de coluna. É o rótulo de formulário do cartão de embarque, não um sobretítulo.
- **Status** (700, 12px, 0.08em, caixa alta): rótulo de status; 13px dentro do portão.
- **Mono** (600, 11 a 13px, tabular): horas, CPF, telefone, contadores, data do dia, metadados da mensagem (10px).

### Named Rules
**The Tabular Rule.** Todo número que se compara ou confere usa Martian Mono com `tabular-nums`. Texto em prosa nunca usa mono.

## Layout

Grade de aplicação: barra de 56px no topo; abaixo, o quadro à esquerda (`min(600px, 44vw)`) e a área principal à direita. O quadro é uma tabela de colunas fixas Hora (60px), Cliente (flex), Tipo (8.5rem), Status (10.5rem), com 14px entre colunas, filtros segmentados e busca acima. A área principal empilha cabeçalho do chat (60px), cartão do pedido, mensagens e o campo de envio fixo embaixo.

Ritmo: 4 / 8 / 12 / 20 / 24px. Margem lateral de 20px no quadro e 24px na conversa; 14px e 10–12px no celular.

Responsivo por container e por viewport:
- Quadro abaixo de 520px de largura: some a coluna Tipo.
- Área principal abaixo de 820px: o cartão passa a duas colunas, nome do cliente e portão ocupam a linha inteira.
- Celular (até 760px): uma coluna; a conversa desliza por cima da lista e o cartão fecha em nome + status + ações, com o botão "Detalhes" para abrir o resto.

## Elevation & Depth

Plano por princípio. Não há `box-shadow` de elevação em nenhuma superfície; a profundidade vem do contraste entre chão, papel e petróleo, e de linhas de 1px. O único `box-shadow` do sistema é o reforço interno de 1px do foco em campos. Diálogos se separam por um véu petróleo translúcido (rgba(10, 30, 34, .5)).

### Named Rules
**The No-Shadow Rule.** Separação é linha, tracejado ou troca de superfície. Sombra projetada não entra.

## Shapes

Cantos discretos e retos: 2px nos quadradinhos de status e no ponto de online, 3px em etiquetas, 4px em botões, campos, abas e avatares (quadrados, não círculos), 6px em balões, menu e campo de envio, 8px no cartão do pedido, no canhoto do login e nos diálogos. O picote tracejado é a forma assinatura: entre segmentos do cartão, na divisória do canhoto do login (2px), no separador de dia, no topo das ações de diálogo e na prévia de anexo.

## Components

### Buttons
- **Shape:** cantos de 4px, altura 38px (32px no pequeno), peso 700, 14px.
- **Padrão:** papel com borda `line-2`; hover passa ao chão.
- **Principal:** petróleo cheio com texto branco; hover `petrol-deep`.
- **Decisão:** Aprovar em verde cheio; Recusar e Pendente em contorno com a cor do status.
- **Fantasma:** sem fundo nem borda, hover no chão.
- **Foco:** contorno de 2px petróleo com 2px de afastamento (branco na barra).

### Inputs / Fields
- **Style:** papel, borda 1px `perf`, cantos de 4px, 15px; rótulo em Label acima.
- **Focus:** borda petróleo + anel interno de 1px, sem brilho.
- **Error:** caixa com borda e texto `status-recusado` sobre fundo rosado.

### Navigation
- Abas na barra petróleo: texto claro, hover em véu branco 8%; aba ativa vira bloco branco com texto petróleo e peso 700. Contador laranja ao lado.
- Filtros segmentados: grupo com borda única; o ativo inverte para tinta com texto papel; contagens em mono.

### Fila (painel do portão)
- Linha de tabela em papel com divisória `line`; hover `hover`; aberta em `petrol-soft`; acesa em `signal-soft` com etiqueta NOVO / MUDOU / MSG n até ser aberta. Pedidos concluídos esmaecem para `ink-3`.
- **Movimento:** linha que muda de posição desliza até o lugar novo (FLIP, 480ms); linha nova entra descendo 6px (360ms); o rótulo de status passa da cor antiga para a nova (900ms).

### Cartão de embarque (assinatura)
- Cartão de papel com cantos de 8px e borda `line-2`; segmentos separados por picote; cada segmento tem chave em Label e valor em 16px/700 (nome do cliente em Display, CPF e telefone em mono).
- Último segmento é o **portão**: petróleo cheio, 172px, rótulo de status branco com quadradinho claro.
- Abaixo: observação e a trilha (quem abriu, quem pegou) com as ações de decisão à direita.
- **Movimento:** ao mudar o status, o portão clareia e volta (900ms) e o status "carimba", vindo de 112% de escala com fade (420ms).

### Mensagens
- Balões de 6px: os dos outros em papel com borda; os próprios em petróleo com texto branco. Autor em 12px/700 na cor do autor. Metadados em mono 10px.
- Mensagem do sistema: faixa centralizada entre duas linhas finas, sem balão.
- Separador de dia: data em mono caixa alta entre dois tracejados.
- **Movimento:** mensagem nova sobe 8px com fade (340ms).

### Diálogos e menu
- Papel, borda `line-2`, cantos de 8px (menu 6px); ações separadas por picote. Entram subindo 6px (260ms).

## Do's and Don'ts

### Do:
- **Do** reservar o laranja para "mudou / chegou" (The One Signal Rule).
- **Do** mostrar status como quadrado + palavra em caixa alta, nas cores `status-*` (claras sobre petróleo).
- **Do** usar Martian Mono tabular para hora, CPF, telefone e contadores.
- **Do** separar segmentos com picote tracejado de 1px `perf`.
- **Do** usar a curva `cubic-bezier(.16, 1, .3, 1)` e durações de 260 a 480ms para deslocamentos; 900ms só para transição de cor.
- **Do** desligar todo deslocamento em `prefers-reduced-motion: reduce`.
- **Do** mudar temas apenas por variáveis de cor e fonte, mantendo o mesmo layout.

### Don't:
- **Don't** usar sombra projetada em cartão, menu ou diálogo (The No-Shadow Rule).
- **Don't** usar laranja em botão, título ou decoração.
- **Don't** usar balões azuis genéricos, ícone de balão de conversa ou avatares redondos no tema padrão.
- **Don't** carregar fontes ou recursos externos; tudo é servido pelo próprio servidor.
- **Don't** imitar a marca da loja.
