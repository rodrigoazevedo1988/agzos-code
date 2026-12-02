---
title: Substituir nos Arquivos
category: Editor
order: 30
---

# Substituir nos Arquivos

Troque um texto em **todos os arquivos da pasta aberta** de uma vez — renomear uma função, corrigir um domínio, atualizar um import — vendo antes exatamente o que vai mudar. Funciona em pastas locais e em pastas remotas via SSH.

![Painel de busca com o campo Substituir aberto e a prévia riscado → novo](img/substituir-nos-arquivos/01-painel.png)

## Como abrir

- **Ctrl+Shift+H** (em qualquer lugar do editor);
- menu **Editar › Substituir nos Arquivos**;
- paleta de comandos (**Ctrl+Shift+P**) › **Pesquisar: Substituir nos Arquivos**;
- no painel **Buscar** (**Ctrl+Shift+F**), clique na **seta** à esquerda do campo de busca para mostrar o campo **Substituir** (clique de novo para escondê-lo).

Se houver um trecho selecionado em uma única linha no editor, ele já entra como termo de busca.

## Passo a passo

1. Abra a pasta do projeto (**Arquivo › Abrir Pasta**).
2. Pressione **Ctrl+Shift+H**.
3. Digite o texto a procurar no campo **Buscar** (mínimo de 2 caracteres).
4. Digite o novo texto no campo **Substituir**. A lista mostra cada ocorrência com o texto antigo **riscado em vermelho** e o novo **em verde**.
5. Revise. Você pode:
   - clicar numa ocorrência para abrir o arquivo exatamente naquele trecho;
   - clicar no **×** de uma ocorrência ou de um arquivo para **descartá-lo** da lista (ele não será substituído);
   - recolher um arquivo clicando no nome dele.
6. Escolha o quanto substituir (os botões aparecem ao passar o mouse):
   - **Substituir** (ícone na linha) — só aquela ocorrência;
   - **Substituir Tudo neste Arquivo** (ícone no cabeçalho do arquivo) — todas as ocorrências listadas daquele arquivo;
   - **Substituir Tudo** (botão ao lado do campo Substituir, ou **Ctrl+Alt+Enter** dentro dele) — tudo o que está na lista.
7. Em **Substituir Tudo**, confirme na janela que mostra quantas ocorrências e quantos arquivos serão alterados.

![Confirmação com o número de ocorrências e arquivos](img/substituir-nos-arquivos/03-confirmar.png)

## Prévia em diff por arquivo

No cabeçalho de cada arquivo, o ícone **Prévia das Substituições (diff)** abre o arquivo inteiro lado a lado: à esquerda como está, à direita como vai ficar. Se estiver tudo certo, clique em **Substituir neste Arquivo**; senão, **Descartar** fecha sem mudar nada.

![Diff de prévia de um arquivo](img/substituir-nos-arquivos/02-previa-diff.png)

## Opções da busca

Os três botões dentro do campo **Buscar** ligam e desligam opções (ficam destacados quando ativos):

| Botão | Opção | Exemplo |
|---|---|---|
| **Aa** | Diferenciar maiúsculas de minúsculas | `Nome` não casa com `nome` |
| **ab** | Palavra inteira | `id` não casa com `idade` nem com `valid`; vale para palavras acentuadas (`ação` não casa com `reação`) |
| **.\*** | Expressão regular (JavaScript) | `get(\w+)\(` |

Clique em **…** (abaixo dos campos) para mostrar **arquivos a incluir** e **arquivos a excluir**. Use padrões glob separados por vírgula:

| Padrão | O que faz |
|---|---|
| `*.ts, *.tsx` | só arquivos TypeScript, em qualquer pasta |
| `src` | só o que está dentro da pasta `src` |
| `src/**/*.{js,jsx}` | JS/JSX dentro de `src` (chaves funcionam) |
| `*.min.js, vendor` (em excluir) | ignora arquivos minificados e a pasta `vendor` |

As pastas `node_modules`, `.git`, `dist`, `build`, `out`, `coverage` e os nomes de **Configurações › Arquivos: Ocultar no Explorer** nunca entram na busca. Arquivos binários e maiores que 5 MB também ficam de fora.

## Expressões regulares e grupos

Com **.\*** ligado, o campo Substituir aceita referências aos grupos capturados:

| No Substituir | Insere |
|---|---|
| `$1`, `$2`… | o grupo 1, 2… |
| `$<nome>` | o grupo nomeado `(?<nome>…)` |
| `$&` | o texto inteiro encontrado |
| `$$` | um `$` literal |
| `\n`, `\t` | quebra de linha, tabulação |

Exemplos:

| Buscar | Substituir | Antes | Depois |
|---|---|---|---|
| `get(\w+)\(` | `obter$1(` | `getNome()` | `obterNome()` |
| `(\w+)@empresa\.com` | `$1@empresa.com.br` | `ana@empresa.com` | `ana@empresa.com.br` |
| `console\.log\((.*)\);` | `logger.debug($1);` | `console.log(x);` | `logger.debug(x);` |
| `(?<ano>\d{4})-(?<mes>\d{2})` | `$<mes>/$<ano>` | `2026-12` | `12/2026` |

Sem a opção de regex, o texto do Substituir entra **literalmente** (`$1` vira `$1` mesmo). A busca é feita **linha a linha**: uma expressão não atravessa quebras de linha. Se a expressão for inválida, o painel mostra **Expressão regular inválida** com o motivo.

## Arquivos abertos com alterações não salvas

Se um arquivo da lista está aberto e tem alterações que você ainda não salvou:

- a busca usa o texto **do editor**, não o do disco;
- a substituição é feita **no editor** e o arquivo continua marcado como modificado — salve com **Ctrl+S** quando quiser gravar;
- no arquivo que está na aba ativa, **Ctrl+Z** desfaz a substituição.

Os demais arquivos são gravados direto no disco. Arquivos abertos sem alterações recarregam sozinhos com o novo conteúdo (e o **Ctrl+Z** do editor também volta ao texto anterior).

## Como desfazer uma substituição em massa

- **Desfazer no aviso:** depois de substituir, o aviso no canto da tela tem o botão **Desfazer** (por 15 segundos). Ele restaura todos os arquivos gravados no disco — exceto os que você alterou de novo depois, que ficam como estão.
- **Histórico Local:** antes de sobrescrever cada arquivo, o Agzos Code guarda a versão anterior no Histórico Local (se o módulo **Histórico local** estiver ligado em Configurações). Abra a linha do tempo do arquivo (**Ctrl+Alt+H**) e procure a versão **“antes de Substituir nos Arquivos”** para comparar ou restaurar.
- **Git:** em projetos com Git, o painel **Git** da barra lateral mostra tudo o que mudou e permite descartar arquivo por arquivo.

## Codificação e finais de linha

O arquivo é regravado com a **mesma codificação** e os **mesmos finais de linha** de antes:

- finais de linha `LF`, `CRLF` (Windows) e até mistos são preservados;
- UTF-8 com ou sem BOM, UTF-16 LE e UTF-16 BE são preservados;
- arquivos em outras codificações (Latin-1/Windows-1252) **não são alterados** — eles aparecem como “ignorados” no aviso final, para não corromper acentos.

## Workspace com várias pastas

Num workspace com mais de uma pasta (**Arquivo › Adicionar Pasta ao Workspace…**), a busca percorre **todas as pastas**, locais ou remotas, na ordem do workspace. Os resultados aparecem **agrupados por pasta**, com o nome dela no cabeçalho.

- **arquivos a incluir/excluir** valem **dentro de cada pasta**: `src` pega a pasta `src` de cada uma delas;
- **Substituir Tudo** troca em todas as pastas de uma vez, e o **Desfazer** do aviso restaura os arquivos de todas elas;
- se uma pasta falhar (por exemplo, um host SSH desconectado), as outras continuam e o painel mostra o aviso daquela pasta.

## Pasta remota (SSH)

Com uma pasta remota aberta (botão **Abrir uma conexão remota**, `><`, na barra de status › escolha o host), a busca roda no próprio servidor (com `rg` se estiver instalado, senão `grep`) e a substituição grava pelos mesmos canais seguros do editor (SFTP). O Histórico Local guarda a versão anterior na sua máquina. Em pastas muito grandes, refine com **arquivos a incluir** para a busca ser mais rápida.

## Atalhos

| Atalho | Ação |
|---|---|
| **Ctrl+Shift+H** | Abrir Substituir nos Arquivos |
| **Ctrl+Shift+F** | Abrir só a busca |
| **Enter** (no campo Buscar) | Buscar agora |
| **Ctrl+Alt+Enter** (no campo Substituir) | Substituir Tudo |
| **Enter** (numa ocorrência) | Abrir o arquivo na ocorrência |

## Perguntas frequentes

**Substituí sem querer. E agora?**
Clique em **Desfazer** no aviso. Se o aviso já sumiu, use a linha do tempo do arquivo (**Ctrl+Alt+H**) e restaure a versão “antes de Substituir nos Arquivos”, ou descarte as mudanças pelo Git.

**Por que o número de resultados diz “lista limitada”?**
A lista mostra no máximo 2.000 ocorrências. **Substituir Tudo** altera só o que está na lista — depois de substituir, a busca roda de novo e mostra o restante. Use **arquivos a incluir** para focar.

**Uma ocorrência não foi substituída e o aviso fala que os arquivos mudaram.**
Cada ocorrência é conferida antes de gravar. Se o arquivo mudou desde a busca (por exemplo, outro programa salvou), aquela ocorrência fica como está. Busque de novo e repita.

**Posso substituir por nada (apagar)?**
Sim: deixe o campo Substituir vazio. A confirmação avisa que as ocorrências serão apagadas.

**Arquivos em `node_modules` entram?**
Não. Essas pastas pesadas ficam sempre de fora, mesmo com **arquivos a incluir**.

**A busca diferencia acentos?**
Sim: `acao` não encontra `ação`. Com **Aa** desligado, só maiúsculas e minúsculas são ignoradas.
