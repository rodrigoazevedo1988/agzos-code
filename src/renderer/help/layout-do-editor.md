---
title: Layout do Editor (grupos de editores)
category: Editor
order: 20
---

# Layout do Editor (grupos de editores)

Divida a área do editor em **grupos**, como no VS Code: dois arquivos lado a lado, o mesmo arquivo em duas posições, uma grade 2×2 com teste, código, documentação e uma imagem de referência. Cada grupo tem as suas próprias abas e a sua aba ativa.

![Editor dividido em dois grupos com o mesmo arquivo](img/layout-do-editor/01-dividir-direita.png)

## Conceitos

- **Grupo de editores**: uma área com faixa de abas própria e um editor (ou visualizador de imagem, PDF, planilha, documento…).
- **Grupo focado**: o grupo em que você clicou por último. A aba ativa dele fica com o destaque na cor do tema; nos outros grupos a aba ativa aparece sem destaque.
- O **título da janela**, a **barra de status** (linguagem, linha e coluna), os comandos da paleta, o Agzos IA e os atalhos de edição sempre agem sobre o **grupo focado**.

## Dividir o editor

Há quatro direções. O arquivo ativo é aberto também no grupo novo, com o mesmo cursor e a mesma rolagem.

| Como | O que faz |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>\</kbd> | Divide o grupo focado **para a direita** |
| Botão **Dividir Editor para a Direita** (ícone de duas colunas) no fim da faixa de abas | Divide **para a direita** |
| **Ver › Layout do Editor › Dividir para Cima / Baixo / Esquerda / Direita** | Divide na direção escolhida |
| Paleta (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>): **Exibir: Dividir Editor para…** | Mesmas quatro direções |

> No macOS use <kbd>Cmd</kbd> no lugar de <kbd>Ctrl</kbd>. Em teclados ABNT2 o atalho <kbd>Ctrl</kbd>+<kbd>\</kbd> usa a tecla <kbd>\</kbd> ao lado do <kbd>Shift</kbd> esquerdo ou ao lado do <kbd>Enter</kbd>, conforme o teclado.

### O mesmo arquivo em dois grupos

Quando o mesmo arquivo está aberto em dois grupos, os dois mostram **o mesmo documento**: o que você digita num aparece no outro na hora, e o indicador de alteração não salva (●) aparece nas duas abas. Cada grupo mantém o seu cursor e a sua rolagem, então dá para ver o começo e o fim de um arquivo longo ao mesmo tempo.

Fechar a aba em um dos grupos **não pergunta nada** (o arquivo continua aberto no outro). A confirmação de alterações não salvas só aparece quando você fecha a última aba daquele arquivo.

## Layouts prontos

Em **Ver › Layout do Editor** escolha um layout pronto:

| Layout | Grupos |
| --- | --- |
| **Único** | 1 grupo |
| **Duas Colunas** | 2 lado a lado |
| **Três Colunas** | 3 lado a lado |
| **Duas Linhas** | 2 empilhados |
| **Três Linhas** | 3 empilhados |
| **Grade (2×2)** | 4 grupos em grade |
| **Duas Linhas à Direita** | 1 grande à esquerda + 2 empilhados à direita |
| **Duas Colunas Embaixo** | 1 grande em cima + 2 lado a lado embaixo |

![Layout em grade 2×2 com grupos vazios](img/layout-do-editor/02-grade.png)

- Os grupos que você já tem ocupam as primeiras posições do layout (da esquerda para a direita, de cima para baixo).
- Posições que sobram aparecem como **Grupo vazio**: arraste uma aba para lá ou clique no grupo e abra um arquivo (<kbd>Ctrl</kbd>+<kbd>P</kbd>).
- Se o layout escolhido tem **menos** grupos do que você tem agora, as abas dos grupos que sobram são juntadas no último grupo do layout. Nenhum arquivo é fechado.

Os mesmos layouts estão na paleta como **Exibir: Layout do Editor — …**.

![Menu Ver › Layout do Editor](img/layout-do-editor/04-menu-layout.png)

## Unir e inverter

- **Unir Todos os Grupos** (Ver › Layout do Editor ou paleta **Exibir: Unir Todos os Grupos de Editores**): junta todas as abas no grupo focado e volta ao layout de um grupo só.
- **Inverter Layout** (<kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>0</kbd>): colunas viram linhas e linhas viram colunas, em todos os níveis. Duas colunas viram duas linhas; a grade 2×2 continua uma grade.

## Mover abas entre grupos

### Arrastando

1. Clique e segure numa aba.
2. Arraste até o destino:
   - **Faixa de abas de outro grupo**: a aba vai para aquele grupo, na posição indicada pela linha vertical colorida.
   - **Centro de um grupo**: a área inteira fica destacada; a aba vai para o fim das abas daquele grupo.
   - **Borda de um grupo** (esquerda, direita, cima ou baixo): metade do grupo fica destacada; ao soltar, o grupo é **dividido** naquela direção e a aba vai para o grupo novo.
   - **Mesma faixa de abas**: reordena as abas do grupo.
3. Solte o botão.

Segure <kbd>Ctrl</kbd> (ou <kbd>Alt</kbd>) ao soltar para **copiar** a aba em vez de mover — o arquivo fica aberto nos dois grupos.

Ao mover a última aba de um grupo, o grupo vazio é fechado automaticamente.

### Pelo menu ou pela paleta

- **Ver › Layout do Editor › Mover Editor para o Próximo Grupo** / **para o Grupo Anterior**.
- Na paleta: **Exibir: Mover Editor para o Próximo Grupo** / **Exibir: Mover Editor para o Grupo Anterior**. Se não houver grupo naquela direção, um grupo novo é criado.

## Focar um grupo pelo teclado

| Atalho | O que faz |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>1</kbd> | Foca o primeiro grupo |
| <kbd>Ctrl</kbd>+<kbd>2</kbd> | Foca o segundo grupo (se só existe um, divide à direita) |
| <kbd>Ctrl</kbd>+<kbd>3</kbd> … <kbd>Ctrl</kbd>+<kbd>9</kbd> | Foca o grupo de número correspondente |

A numeração segue a ordem visual: da esquerda para a direita e de cima para baixo. Os atalhos também funcionam com o foco no terminal integrado.

## Redimensionar

Passe o mouse sobre a linha entre dois grupos: ela fica na cor de destaque do tema e o cursor muda. Arraste para redimensionar. Clique duas vezes na divisória para deixar os grupos do mesmo tamanho. Nenhum grupo fica menor que cerca de 120 pixels.

## Visualizadores dentro de grupos

Imagens, vídeos, áudios, PDFs, planilhas (CSV, XLSX, ODS), documentos (DOCX) e a pré-visualização de Markdown abrem dentro do grupo, como qualquer aba. Dá para ter, por exemplo, o código à esquerda e a imagem de referência à direita.

![Código à esquerda e imagem à direita](img/layout-do-editor/03-visualizador-ao-lado.png)

A pré-visualização de Markdown **ao lado** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>) acompanha o grupo focado.

## Fechar um grupo

- Clique no **×** no fim da faixa de abas do grupo (aparece quando há mais de um grupo), ou
- use a paleta: **Exibir: Fechar Grupo de Editores**, ou
- feche a última aba do grupo.

Arquivos com alterações não salvas que só estavam naquele grupo pedem confirmação. **Arquivo › Fechar Todos os Editores** (<kbd>Ctrl</kbd>+<kbd>K</kbd> <kbd>Ctrl</kbd>+<kbd>W</kbd>) fecha as abas de todos os grupos e volta a um grupo só.

## O layout é lembrado

O layout, os tamanhos, as abas de cada grupo, a aba ativa e o grupo focado são salvos **por pasta**. Ao abrir a mesma pasta de novo (inclusive depois de fechar o Agzos Code), tudo volta como estava.

- Arquivos que foram apagados ou movidos no meio tempo são ignorados; um grupo que ficaria vazio por isso é removido.
- Abas **Sem título** não são restauradas (ainda não existem no disco).
- Sem pasta aberta, o layout não é salvo.

## Resumo de atalhos

| Atalho | Ação |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>\</kbd> | Dividir para a direita |
| <kbd>Ctrl</kbd>+<kbd>1</kbd> … <kbd>9</kbd> | Focar o grupo N |
| <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>0</kbd> | Inverter layout |
| <kbd>Ctrl</kbd>+<kbd>W</kbd> | Fechar a aba ativa do grupo focado |
| <kbd>Ctrl</kbd>+<kbd>K</kbd> <kbd>Ctrl</kbd>+<kbd>W</kbd> | Fechar todas as abas de todos os grupos |
| Arrastar com <kbd>Ctrl</kbd> | Copiar a aba para outro grupo |

Veja também: [Abrir Visualização…](help:abrir-visualizacao).
