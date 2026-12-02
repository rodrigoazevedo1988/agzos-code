---
title: Workspaces com várias pastas
category: Projetos e pastas
order: 20
---

# Workspaces com várias pastas

Um **workspace** junta várias pastas numa mesma janela do Agzos Code. Cada pasta aparece no Explorer como uma raiz própria, que você recolhe e expande separadamente, e a busca, o **Ir para Arquivo** (<kbd>Ctrl</kbd>+<kbd>P</kbd>), o painel Git e o terminal passam a trabalhar com todas elas.

É o mesmo conceito dos workspaces com várias raízes do VS Code. O Agzos Code até abre os arquivos `.code-workspace` do VS Code.

## Quando usar

- **Front-end e back-end em repositórios separados.** Por exemplo, `api/` e `web/` lado a lado, cada um com o seu Git.
- **Uma biblioteca e o app que a usa.** Você edita as duas e testa sem trocar de janela.
- **Monorepo grande.** Você abre só as pastas em que trabalha, em vez da raiz inteira.
- **Documentação junto do código.** A pasta de docs fica aberta ao lado do projeto.

Para um projeto só, continue usando **Abrir Pasta…**: o workspace não traz vantagem nesse caso.

## Workspace × Abrir Pasta

| | Abrir Pasta | Workspace |
| --- | --- | --- |
| Pastas na janela | 1 | quantas você quiser |
| Explorer | a pasta é a raiz da árvore | cada pasta é uma raiz recolhível, com o nome em maiúsculas |
| Arquivo no disco | nenhum | opcional: `.agzos-workspace` (até salvar, o workspace fica **sem título**) |
| Título da janela | nome da pasta | `<nome> (Workspace)` ou `Sem título (Workspace)` |
| Fechar | **Arquivo › Fechar Pasta** | **Arquivo › Fechar Workspace** (avisa se não foi salvo) |

Abrir uma pasta com **Abrir Pasta…** numa janela que tem um workspace substitui o workspace por essa pasta. Se o workspace ainda não foi salvo, o Agzos Code pergunta antes.

## Passo a passo

### Adicionar uma pasta

1. Abra a primeira pasta normalmente (**Arquivo › Abrir Pasta…**).
2. Vá em **Arquivo › Adicionar Pasta ao Workspace…**.
   - Você também pode clicar com o botão direito na raiz do Explorer.
   - Ou pela paleta (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>): **Arquivo: Adicionar Pasta ao Workspace…**.
3. Escolha a pasta no diálogo.

Com duas ou mais pastas, a janela vira um **workspace sem título**. Ele já funciona e é lembrado quando você reabre o app. Mas ainda não existe um arquivo que você possa abrir em outra máquina ou mandar para alguém.

### Remover ou reordenar uma pasta

Clique com o botão direito na raiz da pasta no Explorer e escolha uma das opções:

- **Remover Pasta do Workspace**: tira a pasta da janela. Nada é apagado do disco. As abas de arquivos dessa pasta são fechadas (arquivos com mudanças pedem confirmação).
- **Mover Pasta para Cima** / **Mover Pasta para Baixo**: muda a ordem das raízes. A primeira pasta é a **pasta principal** (veja abaixo).
- **Novo Terminal Nesta Pasta**: abre um terminal já dentro dela.

### Salvar o workspace

1. **Arquivo › Salvar Workspace Como…**
2. Escolha onde salvar e o nome. O Agzos Code acrescenta a extensão `.agzos-workspace`.

Depois de salvo, o título da janela mostra `<nome> (Workspace)`. Adicionar, remover ou reordenar pastas atualiza o arquivo sozinho.

**Dica:** salve o arquivo na pasta que contém os projetos (ou dentro de um deles) e faça commit dele. Assim o time abre o mesmo conjunto de pastas.

### Abrir um workspace

- **Arquivo › Abrir Workspace a partir de Arquivo…** e escolha um `.agzos-workspace` ou `.code-workspace`.
- Ou **Arquivo › Abrir Recente**: os workspaces aparecem como `<nome> (Workspace)`.

Pastas do arquivo que não existem no seu computador são ignoradas, com um aviso.

### Fechar o workspace

**Arquivo › Fechar Workspace** fecha as abas e todas as pastas da janela.

Se o workspace for **sem título**, o Agzos Code pergunta antes:

- **Salvar…** abre o diálogo para criar o `.agzos-workspace`.
- **Não Salvar** fecha sem criar o arquivo.
- **Cancelar** mantém tudo como está.

Fechar a janela com um workspace sem título faz a mesma pergunta. Ao sair do app, **Cancelar** interrompe a saída.

## Formato do arquivo `.agzos-workspace`

É um JSON simples:

```json
{
  "folders": [
    { "path": "api" },
    { "path": "../site", "name": "Frontend" },
    { "path": "ssh://deploy@servidor:22/srv/app" }
  ],
  "settings": {}
}
```

- **`folders`**: lista de pastas, na ordem em que aparecem no Explorer.
  - **`path`**: caminho da pasta. Caminhos relativos são relativos à pasta onde está o próprio arquivo `.agzos-workspace`. Ao salvar, o Agzos Code grava relativo sempre que dá, então o arquivo continua funcionando se você mover o conjunto de pastas inteiro. Pastas remotas ficam como `ssh://…`.
  - **`name`** (opcional): nome exibido na raiz do Explorer e no painel Git, no lugar do nome da pasta.
- **`settings`**: reservado para configurações do workspace. O Agzos Code preserva o conteúdo ao salvar, mas nesta versão ainda não aplica essas configurações.

### Arquivos `.code-workspace` do VS Code

O Agzos Code **lê** `.code-workspace`, inclusive com comentários (`//`) e vírgulas finais. As pastas são lidas de duas formas:

- por `path`;
- por `uri`, nos formatos `file:///…` e `vscode-remote://ssh-remote+<host>/…` (pastas remotas por SSH).

O Agzos Code **não grava** no `.code-workspace`. Se você adicionar ou remover pastas, a mudança vale só para a janela. Para guardá-la, use **Salvar Workspace Como…**: isso cria um `.agzos-workspace`. Ao fechar, o Agzos Code avisa que há mudanças não salvas.

## O que muda em cada parte do editor

- **Explorer:** uma raiz por pasta, recolhível. Recolher Pastas recolhe também as raízes.
- **Ir para Arquivo** (<kbd>Ctrl</kbd>+<kbd>P</kbd>): procura nas pastas todas e mostra `pasta/caminho/arquivo`.
- **Buscar** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>): percorre todas as pastas. Os resultados mostram o nome da pasta na frente.
- **Git:** cada pasta que é repositório aparece em **REPOSITÓRIOS**, no topo do painel Git, com a branch e o número de mudanças. Clique num repositório para ver as mudanças, fazer commit, push e o resto naquele repositório.
- **Terminal:** um terminal novo abre na pasta do arquivo ativo; sem arquivo aberto, abre na primeira pasta. Para escolher a pasta, use **Terminal: Novo Terminal na Pasta do Workspace…** na paleta, ou **Novo Terminal Nesta Pasta** no menu de contexto da raiz.
- **Arquivos alterados fora do editor:** cada pasta tem o seu observador, e a árvore se atualiza sozinha.

### Pasta principal

Alguns recursos ainda trabalham com **uma** pasta: a primeira do workspace. São eles o Agzos IA (agente), os Módulos Agzos (Vassoura, Cofre .env, Árvore, Ao Vivo…), **Executar Tarefa** (lê o `package.json` dela) e **Novo Arquivo…**. Para usar esses recursos em outra pasta, mova-a para o topo com **Mover Pasta para Cima**.

## Reabrir o app

Cada janela lembra as suas pastas. Ao fechar e abrir o Agzos Code de novo, as janelas voltam com as mesmas pastas e com o workspace (salvo ou sem título), na mesma ordem. Pastas que deixaram de existir são ignoradas.

## Segurança

O Agzos Code só dá acesso às pastas que **você** abriu: pelo diálogo, pela lista de recentes ou ao reabrir o app. As pastas listadas num arquivo de workspace só são liberadas quando você abre esse arquivo pelo diálogo ou pelos recentes. Cada janela tem as suas permissões: o que uma janela abriu, as outras não acessam. Remover uma pasta do workspace também tira o acesso a ela.

## Perguntas frequentes

**Posso misturar pastas locais e remotas (SSH)?**
Sim, pelo arquivo de workspace: ponha a URI `ssh://…` da pasta em `folders` (ou use um `.code-workspace` do VS Code com pastas `vscode-remote://ssh-remote+…`). O diálogo de **Adicionar Pasta ao Workspace…** só mostra pastas locais, e abrir uma pasta pelo navegador de pastas SSH (**SSH: Conectar ao Host…**) continua abrindo essa pasta sozinha na janela. Ao abrir o workspace, o Agzos Code conecta ao host (e pede a senha, se for preciso) e adiciona a pasta. Ao **reabrir o app**, as pastas remotas **não** voltam sozinhas, para não pedir credenciais na inicialização. Adicione-as de novo ou reabra o arquivo de workspace. A busca nelas roda no próprio host. O perfil de terminal `SSH: <host>` só aparece quando a **primeira** pasta do workspace é remota. Para ter um terminal no host de outra pasta, use **SSH: Abrir Terminal SSH…** na paleta de comandos.

**O arquivo de workspace guarda as abas abertas?**
Não. Ele guarda só as pastas (e `settings`).

**Posso ter a mesma pasta em duas janelas?**
Sim. Cada janela tem o seu workspace.

**Removi uma pasta por engano. Perdi algo?**
Não. Nada é apagado do disco. Use **Adicionar Pasta ao Workspace…** de novo.

**Por que o título da janela diz "Sem título (Workspace)"?**
O workspace tem várias pastas e ainda não foi salvo. Use **Arquivo › Salvar Workspace Como…**.

**Abri um `.code-workspace` e mudei as pastas. Por que o arquivo não mudou?**
O Agzos Code só lê `.code-workspace` e não altera arquivos do VS Code. Salve como `.agzos-workspace` para guardar as mudanças.

**Os atalhos mudam?**
Não. Todos os comandos de workspace estão no menu **Arquivo** e na paleta de comandos, no grupo **Arquivo:**.
