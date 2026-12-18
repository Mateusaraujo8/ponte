---
version: 1
slug: "public-index-html"
primary_target: "public/index.html"
related_targets: ["public/css/app.css","public/js/main.js"]
---

# Ponte · app (conversas e pedidos)

Mode: Operate. Público: equipe do cartão (atendimento no balcão, análise, supervisora, TI), desktop o dia todo; celular é exceção.
Tarefa: acompanhar a fila de pedidos de análise e conversar sobre cada um; nada pode passar despercebido.
Restrições: HTML/CSS/JS puro, CSP 'self' (fontes servidas localmente, sem estilo inline), pt-BR, respeitar reduzir movimento.
Pedido do usuário: não parecer feito por IA; incluir animações sutis (mensagem entrando, status mudando de cor, transição lista/conversa).

## Direction contract

THESIS: Cada pedido é um cartão de embarque em segmentos e a fila é o painel do portão; recusa o chat genérico de lista + balões azuis com cartões iguais.
OWN-WORLD: Barra petróleo #0e3b43, chão #eef0ee, painéis brancos com linhas finas, picote tracejado entre segmentos do cartão, números e CPF em mono tabular, status como quadradinho de cor + rótulo em caixa alta; laranja #ff6b1a reservado só para "mudou / novo"; sem sombras de cartão, sem balão-ícone.
STORY: A analista abre e vê a fila ordenada por chegada com o que mudou aceso; abre o pedido, lê o cartão (cliente, tipo, CPF, telefone, status, quem abriu e quem pegou) e conversa abaixo; o atendimento vê as conversas e acompanha o status do seu pedido.
FIRST VIEWPORT: Barra superior petróleo com PONTE, abas Conversas/Pedidos/Pessoas com contador laranja; à esquerda (~600px) o painel de pedidos em tabela de colunas fixas Hora, Cliente, Tipo, Status, com filtros segmentados acima; à direita o cartão de embarque do pedido aberto (segmento final petróleo com status e ação Decidir) e a conversa abaixo com campo de envio fixo.
FORM: Cartão de embarque + painel do portão (vernacular-ephemera-boarding-pass-and-gate-board), terceira rodada ousada, líder do sorteio; seed:d54dafdd5022ec40. Sinal: a linha que mudou desliza para o lugar novo e fica acesa em laranja até ser vista. Movimento: mensagem nova entra subindo 8px com fade, troca de status vira a cor, conversa desliza sobre a lista no celular; reduzir movimento desliga deslocamentos.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
