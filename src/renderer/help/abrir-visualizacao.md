---
title: Abrir Visualização…
category: Editor
order: 21
---

# Abrir Visualização…

Um seletor rápido com **todas as visualizações do Agzos Code** num lugar só: painéis da barra lateral, abas do painel inferior, telas do editor e os Módulos Agzos. Digite parte do nome e pressione <kbd>Enter</kbd> para abrir (ou focar, se já estiver aberta).

![Seletor Abrir Visualização com os grupos Barra Lateral, Painel, Editor e Módulos Agzos](img/abrir-visualizacao/01-seletor.png)

## Como abrir

| Como | |
| --- | --- |
| Atalho | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> (no macOS, <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>) |
| Menu | **Ver › Abrir Visualização…** |
| Paleta de comandos | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> e digite **Exibir: Abrir Visualização…** |

O atalho funciona com o foco em qualquer lugar, inclusive no terminal integrado.

## Passo a passo

1. Pressione <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>. O seletor aparece no topo da janela, com a lista agrupada.
2. Digite parte do nome — por exemplo `term` para **Terminal** ou `prob` para **Problemas**. A busca é aproximada: as letras precisam aparecer na ordem, não necessariamente juntas. Você também pode buscar pelo nome do grupo (`painel`, `barra`).
3. Use <kbd>↑</kbd> e <kbd>↓</kbd> para escolher.
4. Pressione <kbd>Enter</kbd> (ou clique) para abrir. <kbd>Esc</kbd> fecha sem abrir nada e devolve o foco para onde ele estava.

![Busca por "termi" no seletor](img/abrir-visualizacao/02-busca.png)

Sem texto digitado, a lista aparece na ordem dos grupos, com uma linha separando cada grupo. Ao digitar, a ordem passa a ser por relevância; o nome do grupo continua à direita de cada item.

## O que aparece na lista

### Barra Lateral

| Visualização | Atalho |
| --- | --- |
| Explorer | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> |
| Busca | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> |
| Controle do Código-Fonte (Git) | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> |
| Módulos Agzos | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd> |
| Agzos IA | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>A</kbd> |

### Painel

| Visualização | Atalho |
| --- | --- |
| Terminal | <kbd>Ctrl</kbd>+<kbd>`</kbd> |
| Portas | — |
| Saída (Output) | — |
| Problemas | — |

### Editor

| Visualização | Atalho |
| --- | --- |
| Configurações | <kbd>Ctrl</kbd>+<kbd>,</kbd> |
| Atalhos de Teclado | <kbd>Ctrl</kbd>+<kbd>K</kbd> <kbd>Ctrl</kbd>+<kbd>S</kbd> |
| Boas-vindas | — |
| Linha do Tempo do Arquivo | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>H</kbd> |

### Módulos Agzos

Cada módulo habilitado no hub (Vassoura de Produção, Cofre .env, Snippets, Agzos Árvore, Agzos Snap…) aparece aqui e abre direto na barra lateral.

Recursos novos (por exemplo, **Executar e Depurar** e o **Console de Depuração**) entram na lista automaticamente quando estão disponíveis, no grupo correspondente.

## Para quem desenvolve recursos do Agzos Code

As visualizações vêm de um registro simples, em `src/renderer/scripts/view-registry.js`. Para aparecer no seletor, registre a sua:

```js
import { registerView, registerGroup } from './view-registry.js';

// Opcional: um grupo próprio (order define a posição entre os grupos;
// Barra Lateral = 10, Painel = 20, Editor = 30, Módulos Agzos = 40)
registerGroup({ id: 'debug', label: 'Depuração', order: 15 });

const remover = registerView({
  id: 'debug.run',             // único; registrar de novo com o mesmo id substitui
  label: 'Executar e Depurar',
  group: 'sidebar',            // 'sidebar' | 'panel' | 'editor' | 'modules' | grupo registrado
  icon: 'bug',                 // ícone Lucide (opcional)
  hint: 'Ctrl+Shift+D',        // atalho mostrado à direita (opcional)
  order: 60,                   // ordem dentro do grupo (opcional)
  when: () => true,            // devolve false para esconder (opcional)
  open: () => { /* abre ou foca a visualização */ },
});

// remover() tira a visualização da lista
```

Grupos desconhecidos caem em **Outras**, no fim da lista.

Veja também: [Layout do Editor](help:layout-do-editor).
