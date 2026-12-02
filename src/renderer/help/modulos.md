---
title: Módulos Agzos
category: Módulos
order: 1
---

# Módulos Agzos

Os Módulos Agzos são utilidades nativas do editor: vêm instalados, não dependem de extensões e cada um pode ser ligado ou desligado.

## Onde encontrar

- Clique em **Módulos Agzos** na barra de atividades (ou pressione <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd>). A lateral mostra um cartão por módulo, com o estado: Habilitado, Desabilitado ou Em breve.
- Clique num cartão para abrir o módulo na lateral. **← Módulos** volta para a lista.
- Para ver tudo com calma, clique em **Expandir** (o ícone de setas no cabeçalho da lateral). O modal grande traz busca, filtros e, para cada módulo, o que ele faz, como usar, atalhos, configurações e uma captura de tela.

## Usando o modal expandido

1. Digite na busca para filtrar por nome, descrição ou comando.
2. Use os filtros **Todos**, **Habilitados**, **Desabilitados** e **Em breve**.
3. Navegue pela lista com <kbd>↑</kbd> e <kbd>↓</kbd>; o detalhe acompanha a seleção.
4. Pressione <kbd>Enter</kbd> (ou clique em **Abrir módulo**) para abrir o módulo na lateral.
5. Use a chave **Habilitado** para ligar ou desligar o módulo, e **Documentação** para abrir esta página na seção do módulo.
6. <kbd>Esc</kbd> fecha o modal.

> Ligar e desligar pelo modal é o mesmo que mudar em **Configurações › Módulos Agzos**: vale para todas as janelas.

## Vassoura de Produção

Remove chamadas de console, comentários comuns, imports não usados e código morto de arquivos JavaScript e TypeScript antes do deploy. Toda limpeza mostra um diff antes de gravar e pode ser desfeita.

![Vassoura de Produção em uso no Agzos Code](img/modulos/broom.png)

### Como usar

1. Abra um arquivo .js, .jsx, .ts ou .tsx.
2. Rode "Agzos: Limpar Código de Produção (arquivo atual)" na paleta, ou clique com o botão direito no editor e escolha "Limpar código de produção".
3. Revise o diff e clique em "Salvar e limpar".
4. Para o projeto inteiro, abra o módulo e analise o workspace: marque os arquivos e clique em "Limpar selecionados".
5. Mudou de ideia? Use "Desfazer" no aviso ou "Agzos: Desfazer última limpeza".

### Atalhos e comandos

- <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>: Paleta de comandos (comandos "Agzos: Limpar…")
- Paleta: **Agzos: Limpar Código de Produção (arquivo atual)**
- Paleta: **Agzos: Limpar Código de Produção (workspace)**
- Paleta: **Agzos: Desfazer última limpeza**

### Configurações

- **Regras**: Liga ou desliga cada limpeza: console, comentários, imports não usados e código morto.
- **Métodos de console mantidos**: Nunca remove os métodos listados (padrão: error, warn).
- **Contador na barra de status**: Mostra quantos itens a Vassoura removeria do arquivo atual.

## Cofre .env

Mostra os arquivos .env do projeto com os valores sempre mascarados, compara com o .env.example e bloqueia commits que levariam segredos para o repositório.

![Cofre .env em uso no Agzos Code](img/modulos/envVault.png)

### Como usar

1. Abra uma pasta que tenha arquivos .env.
2. Abra o módulo pela lista ou com "Agzos: Abrir Cofre .env".
3. Para ver um valor, segure o clique por meio segundo (ou segure Alt com o mouse sobre a linha). Ele volta a ser mascarado sozinho.
4. Copie, edite, adicione ou remova chaves direto no cartão do arquivo.
5. Gere o .env.example pelo cartão do arquivo. Se o Cofre avisar, adicione o .env ao .gitignore.
6. Clique em "Instalar proteção pre-commit" para bloquear commits que levariam segredos.

### Atalhos e comandos

- <kbd>Alt</kbd>: Segure com o mouse sobre a linha para revelar o valor
- Paleta: **Agzos: Abrir Cofre .env**
- Paleta: **Agzos: Verificar segredos no stage**

### Configurações

- **Bloquear commits com segredos**: Antes de commitar, verifica o stage e bloqueia se achar possíveis segredos.
- **Tempo de revelação**: Quantos segundos um valor revelado fica visível (3 a 120).

## Snippets

Biblioteca de componentes Agzos (HTML + Tailwind) com miniatura. Insira com um clique ou arrastando para o editor; em arquivos .jsx e .tsx o HTML vira JSX.

![Snippets em uso no Agzos Code](img/modulos/snippets.png)

### Como usar

1. Abra o módulo pela lista ou com "Agzos: Abrir Snippets".
2. Busque pelo nome ou filtre por categoria.
3. Clique no card para inserir no cursor, ou arraste até a linha desejada.
4. Para guardar o seu: selecione o código, clique com o botão direito e escolha "Salvar seleção como snippet".

### Atalhos e comandos

- Paleta: **Agzos: Abrir Snippets**
- Paleta: **Agzos: Salvar seleção como snippet**
- Paleta: **Agzos: Novo snippet**

## Agzos Git Slider

Linha do tempo do arquivo: commits do Git e versões do histórico local lado a lado, com diff em relação ao presente e restauração de qualquer versão.

![Agzos Git Slider em uso no Agzos Code](img/modulos/gitSlider.png)

### Como usar

1. Abra um arquivo do projeto.
2. Pressione Ctrl+Alt+H ou clique no relógio da barra das abas.
3. Clique ou arraste pelos marcadores para ver o diff daquela versão com o presente.
4. Use "Comparar com a anterior" para ver só o que mudou naquela versão.
5. Clique em "Restaurar esta versão" para voltar o arquivo, ou pressione Esc para sair.

### Atalhos e comandos

- <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>H</kbd>: Abrir ou fechar a linha do tempo
- <kbd>←</kbd>+<kbd>→</kbd>: Versão anterior ou seguinte
- <kbd>Esc</kbd>: Voltar ao presente
- Paleta: **Agzos: Linha do tempo do arquivo**

### Configurações

- **Máximo de commits**: Quantos commits recentes do arquivo mostrar (10 a 2000).
- **Histórico local**: Guarda uma cópia a cada salvamento; limites por arquivo, por dias e de espaço total.

## Agzos Erros na Linha

Mostra a mensagem de erros e avisos no fim da própria linha, com a cor da severidade, sem precisar passar o mouse.

![Agzos Erros na Linha em uso no Agzos Code](img/modulos/inlineErrors.png)

### Como usar

1. Deixe o módulo habilitado.
2. Abra um arquivo com erro ou aviso: a mensagem aparece no fim da linha.
3. Passe o mouse sobre a linha para ler a mensagem inteira.
4. Escolha quais severidades aparecem e se a mensagem fica só na linha do cursor.

### Configurações

- **Severidades**: Quais aparecem na linha: error, warning e info.
- **Só na linha do cursor**: Mostra a mensagem apenas onde o cursor está.

## Agzos Erros Claros

Deixa legíveis as mensagens do TypeScript e do JavaScript no hover e no painel Problemas: tipos longos quebrados e indentados, trechos de tipo realçados e link para a documentação do erro.

![Agzos Erros Claros em uso no Agzos Code](img/modulos/prettyErrors.png)

### Como usar

1. Deixe o módulo habilitado.
2. Passe o mouse sobre um erro sublinhado no editor.
3. Leia os tipos já quebrados em linhas; o código do erro (ex.: TS2322) abre a documentação.

## Agzos Marca-texto

Colore comentários pelo marcador do início: ! alerta, ? dúvida, TODO, * destaque e // riscado. Funciona com //, #, --, /* */ e <!-- --> conforme a linguagem.

![Agzos Marca-texto em uso no Agzos Code](img/modulos/highlighter.png)

### Como usar

1. Escreva um comentário começando com um marcador, como "// ! cuidado aqui" ou "# TODO: revisar".
2. O comentário ganha a cor do marcador na hora.
3. Crie seus marcadores em Configurações, no formato MARCADOR=#cor.

### Configurações

- **Marcadores e cores**: Lista "marcador=#cor" separada por vírgula (ex.: TODO=#FF9800, NOTE=#00BCD4).

## Agzos Formatador

"Formatar Documento" usa o Prettier embutido em JS, TS, JSX, TSX, JSON, CSS, SCSS, LESS, HTML, Markdown e YAML, respeitando o .prettierrc do projeto. Nas demais linguagens, usa o formatador do editor.

![Agzos Formatador em uso no Agzos Code](img/modulos/formatter.png)

### Como usar

1. Abra um arquivo de uma das linguagens suportadas.
2. Pressione Shift+Alt+F (ou "Formatar Documento" no menu do editor).
3. Se o projeto tiver .prettierrc, .prettierrc.json ou .prettierrc.yaml, as regras dele valem.
4. Para formatar ao salvar, ligue a opção da linguagem em Configurações.

### Atalhos e comandos

- <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd>: Formatar Documento
- Paleta: **Formatar Documento**

### Configurações

- **Formatar ao salvar**: Uma opção por linguagem: JavaScript, TypeScript, JSON, CSS, SCSS, LESS, HTML, Markdown e YAML.

## Agzos Árvore

Gera a árvore de pastas em texto para copiar, inserir no editor ou salvar em ARVORE.md. Respeita o .gitignore e vai até 5 mil entradas.

![Agzos Árvore em uso no Agzos Code](img/modulos/tree.png)

### Como usar

1. Clique com o botão direito numa pasta do Explorer e escolha "Gerar árvore (Agzos Árvore)", ou use a paleta.
2. Ajuste a profundidade e as opções (só pastas, arquivos ocultos, .gitignore).
3. Copie, insira no cursor ou crie o ARVORE.md.

### Atalhos e comandos

- Paleta: **Agzos Árvore: Gerar árvore do projeto**

## Agzos Snap

Transforma o código selecionado numa imagem PNG com o tema do editor, fundo, moldura e números de linha, pronta para compartilhar.

![Agzos Snap em uso no Agzos Code](img/modulos/snap.png)

### Como usar

1. Selecione um trecho de código (sem seleção, vale o arquivo inteiro).
2. Clique com o botão direito no editor e escolha "Agzos Snap: Capturar código", ou use a paleta.
3. Ajuste fundo, moldura e números de linha na prévia.
4. Clique em "Salvar PNG" ou copie a imagem.

### Atalhos e comandos

- Paleta: **Agzos Snap: Capturar código**

### Configurações

- **Marca d'água**: Marca "Agzos Code" ligada por padrão (pode ser desligada em cada captura).

## Agzos Ao Vivo

Servidor local (127.0.0.1) que serve a pasta do projeto e recarrega o navegador a cada salvamento.

![Agzos Ao Vivo em uso no Agzos Code](img/modulos/liveServer.png)

### Como usar

1. Clique com o botão direito numa pasta ou num .html e escolha "Abrir com Agzos Ao Vivo", ou use a paleta.
2. O navegador abre na página servida.
3. Salve um arquivo: o navegador recarrega sozinho.
4. Clique em "Ao Vivo" na barra de status para abrir de novo ou parar o servidor.

### Atalhos e comandos

- Paleta: **Agzos Ao Vivo: Abrir**
- Paleta: **Agzos Ao Vivo: Parar**

### Configurações

- **Porta inicial**: Primeira porta tentada; se estiver ocupada, usa a próxima livre.

## Em breve

- **Sandbox de Componentes**: Pré-visualize componentes React e Next.js isolados, sem subir o projeto inteiro. Ainda em desenvolvimento.

Os módulos marcados como Em breve aparecem na lista, mas ainda não abrem.

Veja também: [Central de Ajuda](help:central-de-ajuda).
