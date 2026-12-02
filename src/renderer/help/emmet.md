---
title: Emmet
category: Editor
order: 40
---

# Emmet

O Emmet transforma abreviações curtas em HTML e CSS completos. Digite `ul>li*3`, aperte **Tab** e o editor escreve a lista inteira, com o cursor já dentro do primeiro item.

![Sugestão Emmet no autocomplete](img/emmet/01-sugestao.png)

## Onde funciona

| Arquivo | Linguagem do Emmet | Observação |
|---|---|---|
| `.html`, `.htm`, `.php` | HTML | |
| `.vue`, `.svelte` | HTML | o template usa as mesmas abreviações |
| `.jsx`, `.tsx` | JSX | usa `className` e `htmlFor` em vez de `class` e `for` |
| `.css`, `.scss`, `.less` | CSS | propriedades e valores (`m10`, `df`, `bgc`) |

Em `.js`/`.ts` comuns o Emmet fica desligado, para não atrapalhar o código.

## Três jeitos de expandir

1. **Tab** — digite a abreviação e aperte **Tab**. Se não houver abreviação válida antes do cursor, o Tab funciona normalmente (indenta).
2. **Sugestão** — enquanto você digita (ou com **Ctrl+Space**), a lista de sugestões mostra um item marcado **Emmet**; os detalhes da sugestão trazem a prévia do resultado (com a lista aberta, **Ctrl+Space** mostra ou esconde os detalhes). **Enter** ou **Tab** aceitam.
3. **Comando** — menu **Editar › Expandir Abreviação Emmet**, ou a paleta (**Ctrl+Shift+P**) › **Emmet: Expandir Abreviação**. O comando expande qualquer abreviação, inclusive tags personalizadas como `meu-componente`.

![Resultado expandido com o cursor no primeiro tabstop](img/emmet/02-expandido.png)

## Navegando pelo resultado (tabstops)

Depois de expandir, o cursor vai para o primeiro lugar a preencher (por exemplo, dentro do primeiro `<li>`). Digite o conteúdo e aperte **Tab** para ir ao próximo lugar; **Shift+Tab** volta. **Esc** sai dessa navegação.

## Exemplos de HTML

| Abreviação | Resultado |
|---|---|
| `ul>li*3` | `<ul>` com três `<li></li>` |
| `div.card>h2+p` | `<div class="card">` com `<h2></h2>` e `<p></p>` dentro |
| `!` | esqueleto HTML5 completo (`<!DOCTYPE html>`, `<head>`, `<body>`) |
| `nav>ul>li*4>a` | menu com quatro links |
| `#topo` | `<div id="topo"></div>` |
| `.linha>.col*2` | `div.linha` com duas `div.col` |
| `a[href=/contato]{Fale conosco}` | `<a href="/contato">Fale conosco</a>` |
| `ul>li.item$*3` | `li.item1`, `li.item2`, `li.item3` (`$` numera) |
| `form>(label+input)*2+button` | formulário com dois pares rótulo/campo e um botão |
| `table>tr*2>td*3` | tabela 2 × 3 |
| `img` | `<img src="" alt="">` |
| `link:css` | `<link rel="stylesheet" href="style.css">` |
| `inp` | `<input type="text" name="" id="">` |
| `btn` | `<button></button>` |

Operadores: `>` filho, `+` irmão, `^` sobe um nível, `*N` repete, `.` classe, `#` id, `[atributo=valor]`, `{texto}`, `( )` agrupa, `$` número.

## Exemplos em JSX/TSX

| Abreviação | Resultado |
|---|---|
| `div.card` | `<div className="card"></div>` |
| `label[for=email]` | `<label htmlFor="email"></label>` |
| `ul>li*2` | `<ul>` com dois `<li></li>` |

Para não atrapalhar o JavaScript, em JSX o **Tab** só expande no começo da linha ou logo depois de `>`, `(`, `?`, `:`, `&&`, `||` ou `return` — então `this.state` + Tab nunca vira HTML. O comando do menu e a sugestão funcionam em qualquer lugar.

## Exemplos de CSS, SCSS e Less

| Abreviação | Resultado |
|---|---|
| `m10` | `margin: 10px;` |
| `p10-20` | `padding: 10px 20px;` |
| `w100p` | `width: 100%;` |
| `fz14` | `font-size: 14px;` |
| `df` | `display: flex;` |
| `jcc` | `justify-content: center;` |
| `aic` | `align-items: center;` |
| `tac` | `text-align: center;` |
| `bgc` | `background-color: #fff;` (com o valor selecionado para trocar) |
| `pos` | `position: relative;` (idem) |
| `bd` | `border: 1px solid #000;` (cada parte é um tabstop) |

No CSS o Tab expande no começo de uma declaração (linha vazia, depois de `{` ou de `;`).

## Envolver com Abreviação

Coloca o texto selecionado **dentro** do resultado de uma abreviação.

1. Selecione o texto (sem seleção, vale a linha atual).
2. Menu **Editar › Envolver com Abreviação Emmet…** ou paleta › **Emmet: Envolver com Abreviação**.
3. Digite a abreviação e clique em **Envolver**.

| Seleção | Abreviação | Resultado |
|---|---|---|
| `Olá` | `div.box` | `<div class="box">Olá</div>` |
| duas linhas `Um` / `Dois` | `ul>li*` | `<ul><li>Um</li><li>Dois</li></ul>` (um `li` por linha) |
| `Fale conosco` | `a[href=/contato]` | `<a href="/contato">Fale conosco</a>` |

Use `*` **sem número** para repetir o elemento uma vez por linha selecionada.

## Configuração

**Configurações** (**Ctrl+,**) › busque “Emmet” › **Emmet: Expandir com Tab** (ligada por padrão). Desligada, o Tab volta a ser só Tab; a sugestão e os comandos continuam funcionando.

## Atalhos

| Atalho | Ação |
|---|---|
| **Tab** | Expandir a abreviação antes do cursor / ir ao próximo tabstop |
| **Shift+Tab** | Tabstop anterior |
| **Ctrl+Space** | Abrir sugestões (com a prévia do Emmet) |
| **Esc** | Fechar a sugestão / sair dos tabstops |
| **Ctrl+Z** | Desfazer a expansão inteira |

Não há atalho fixo para **Expandir Abreviação** e **Envolver com Abreviação**: use o menu **Editar** ou a paleta.

## Perguntas frequentes

**Apertei Tab e só indentou.**
Não havia abreviação válida antes do cursor: o cursor estava no meio de uma palavra, dentro de uma tag (`<div cla|`), a palavra não é uma tag HTML conhecida (`foo`) ou, em JSX, o texto não está numa posição de JSX. Use **Editar › Expandir Abreviação Emmet** para forçar.

**Apertei Tab e entrou uma sugestão em vez do Emmet.**
Com a lista de sugestões aberta, o Tab aceita a sugestão selecionada (como no VS Code). Aperte **Esc** antes do Tab, ou escolha o item **Emmet** na lista.

**Funciona em arquivos `.js` com JSX?**
O Tab e a sugestão só ligam em `.jsx` e `.tsx`. Em `.js`, renomeie para `.jsx` ou use o HTML direto.

**Como escrevo um `$` literal no texto?**
Escape com barra: `p{custa \$5}` gera `<p>custa $5</p>`.

**O `!` não expandiu.**
Ele precisa estar sozinho na linha, num arquivo HTML, Vue ou Svelte.
