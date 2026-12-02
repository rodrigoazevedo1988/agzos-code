---
title: Executar e Depurar
category: Executar e Depurar
order: 50
---

# Executar e Depurar

O Agzos Code tem um depurador integrado para **JavaScript e TypeScript (Node.js)** e executa programas **Python**. Você pode pausar o programa em pontos de interrupção, andar linha a linha, ver variáveis, inspecionar expressões e avaliar código no **Console de Depuração**.

Tudo fica no menu **Executar**, na paleta de comandos (`Ctrl+Shift+P`, digite "Executar:") e na visualização **Executar e Depurar** da barra de atividades (ícone de inseto com "play", ou `Ctrl+Shift+D`).

![Programa pausado em um ponto de interrupção](img/executar-e-depurar/pausado.png)

## Começo rápido (sem configurar nada)

1. Abra a pasta do projeto (**Arquivo › Abrir Pasta…**).
2. Abra um arquivo `.js`, `.mjs`, `.cjs`, `.ts` ou `.py`.
3. Clique na **margem à esquerda dos números de linha** para criar um ponto de interrupção (bolinha vermelha). Ou deixe o cursor na linha e aperte `F9`.
4. Aperte `F5` (**Executar › Iniciar Depuração**).
5. O programa para na linha marcada: ela fica destacada em amarelo, com uma seta na margem.
6. Use a **barra flutuante** no topo do editor (ou os atalhos abaixo) para continuar, andar linha a linha ou parar.

Sem `launch.json`, o `F5` depura **o arquivo ativo** com o `node` do seu PATH, na pasta aberta. Para executar sem pausar em nada, use `Ctrl+F5` (**Executar Sem Depuração**).

> Antes de iniciar, o Agzos Code salva os arquivos alterados.

## Atalhos

| Ação | Atalho | Menu Executar |
|---|---|---|
| Iniciar Depuração / Continuar | `F5` | Iniciar Depuração · Continuar |
| Executar Sem Depuração | `Ctrl+F5` | Executar Sem Depuração |
| Parar | `Shift+F5` | Parar Depuração |
| Reiniciar | `Ctrl+Shift+F5` | Reiniciar Depuração |
| Pausar (com o programa rodando) | `F6` | — (botão na barra flutuante) |
| Depuração Parcial (passar por cima) | `F10` | Depuração Parcial |
| Intervir (entrar na função) | `F11` | Intervir |
| Sair da Função | `Shift+F11` | Sair da Função |
| Alternar Ponto de Interrupção | `F9` | Alternar Ponto de Interrupção |
| Abrir Executar e Depurar | `Ctrl+Shift+D` | Ver › Executar e Depurar |

`F11` só vira **Intervir** com a sessão pausada; fora disso continua sendo **Tela Cheia**. No macOS use `Cmd` no lugar de `Ctrl` onde aparecer.

## Pontos de interrupção

- **Criar/remover:** clique na margem do editor ou `F9` na linha do cursor. Ao passar o mouse na margem aparece uma bolinha clara indicando onde o ponto será criado.
- **Menu da margem (botão direito):** *Adicionar Ponto de Interrupção*, *Adicionar Ponto de Interrupção Condicional…*, *Adicionar Ponto de Log…* e, num ponto existente, *Editar*, *Desabilitar/Habilitar* e *Remover*.
- **Executar › Novo Ponto de Interrupção:** *Ponto de Interrupção Condicional…* ou *Ponto de Log…* na linha do cursor.
- **Executar › Habilitar / Desabilitar / Remover Todos os Pontos de Interrupção.**
- Os pontos podem ser criados **antes** de iniciar: eles são enviados ao programa quando a sessão conecta.
- Eles ficam salvos **por pasta**: fechar e abrir a pasta de novo mantém os pontos.
- Ao editar o arquivo, os pontos acompanham a linha (inserir linhas acima empurra o ponto para baixo).

Tipos de ponto (no diálogo, deixe em branco o que não usar):

| Campo | O que faz | Exemplo |
|---|---|---|
| Condição | Pausa só quando a expressão for verdadeira | `total > 100` |
| Contagem de acertos | Pausa conforme o número de vezes que a linha passou | `3` (a partir do 3º), `== 2`, `> 5`, `% 10` (a cada 10) |
| Mensagem de log | **Não pausa**: escreve a mensagem no Console de Depuração. Trechos entre chaves são avaliados | `total = {total}, item = {item.nome}` |

Na margem: **bolinha vermelha** = ponto normal; **anel vermelho** = condicional; **losango amarelo** = ponto de log; **cinza** = desabilitado; **contorno vazio** = ainda não vinculado ao código em execução (ex.: arquivo que o programa ainda não carregou).

## A visualização Executar e Depurar

- **Topo:** seletor da configuração (as do `launch.json`, *Arquivo ativo* e *Adicionar Configuração…*), botão **Iniciar** (▶), engrenagem para abrir o `launch.json` e botão *Executar Sem Depuração*.
- **Variáveis:** escopos do ponto pausado (*Local*, *Closure*, *Bloco*, *Módulo*, *Global*…). Clique na seta para expandir objetos e arrays.
- **Inspeção:** expressões reavaliadas a cada pausa. Use **+** para adicionar e **×** para remover; elas ficam salvas por pasta.
- **Pilha de Chamadas:** funções em execução. Clicar num item abre o arquivo na linha e troca as variáveis/inspeção para aquele nível. Itens cinza são internos do Node.
- **Pontos de Interrupção:** lista com caixa para habilitar/desabilitar, editar (lápis) e remover (×). Também tem *Exceções não capturadas* e *Exceções capturadas* para pausar quando uma exceção acontecer.

Durante a sessão aparecem a **barra flutuante** (Continuar/Pausar, Depuração Parcial, Intervir, Sair da Função, Reiniciar, Parar — dá para arrastar pela alça) e o nome da sessão na barra de status, que fica laranja enquanto você depura.

## Configurações (launch.json)

Para argumentos, variáveis de ambiente, scripts npm ou anexar a um processo, crie um `launch.json`:

- **Executar › Abrir Configurações de Depuração** cria `.agzos/launch.json` com um modelo comentado (ou abre o que já existe).
- **Executar › Adicionar Configuração…** insere um modelo pronto: *Node.js: Arquivo Atual*, *Node.js: Programa*, *Node.js: Script npm*, *Node.js: Anexar por Porta* e *Python: Arquivo Atual*.

O Agzos Code lê `.agzos/launch.json` e, se não existir, o **`.vscode/launch.json` do VS Code** (comentários e vírgulas sobrando são aceitos).

![launch.json criado pelo Agzos Code](img/executar-e-depurar/launch-json.png)

### Campos aceitos

| Campo | Descrição |
|---|---|
| `type` | `node` ou `pwa-node` (JavaScript/TypeScript); `python` ou `debugpy` (executar Python) |
| `request` | `launch` (iniciar) ou `attach` (anexar a um node já rodando) |
| `name` | Nome no seletor |
| `program` | Arquivo a executar (relativo à pasta ou absoluto) |
| `args` | Lista de argumentos do programa |
| `cwd` | Pasta de trabalho (padrão: a pasta aberta) |
| `env` | Variáveis de ambiente extras (`null` remove uma variável) |
| `runtimeExecutable` | Outro executável: `npm`, `yarn`, `pnpm`, um node específico ou o Python a usar |
| `runtimeArgs` | Argumentos do executável (ex.: `["run-script", "dev"]`, `["--trace-warnings"]`) |
| `stopOnEntry` | `true` para pausar na primeira linha |
| `port`, `address` | Para `attach`: porta do inspector (só `127.0.0.1`/`localhost`) |
| `console` | Aceito por compatibilidade; a saída sempre vai para o Console de Depuração |
| `module` | Python: roda um módulo (`python -m módulo`) |

Variáveis: `${workspaceFolder}`, `${workspaceFolderBasename}`, `${file}`, `${relativeFile}`, `${fileBasename}`, `${fileBasenameNoExtension}`, `${fileDirname}`, `${fileExtname}`, `${cwd}`, `${userHome}`, `${pathSeparator}`, `${env:NOME}`.

### Exemplos

```jsonc
{
  "version": "0.2.0",
  "configurations": [
    {
      // Depura o arquivo aberto no editor
      "type": "node",
      "request": "launch",
      "name": "Node.js: arquivo atual",
      "program": "${file}"
    },
    {
      // Ponto de entrada fixo, com argumentos e variáveis
      "type": "node",
      "request": "launch",
      "name": "API local",
      "program": "${workspaceFolder}/src/server.js",
      "args": ["--porta", "3000"],
      "env": { "NODE_ENV": "development" }
    },
    {
      // Roda "npm run dev" e depura o processo node do script
      "type": "node",
      "request": "launch",
      "name": "npm run dev",
      "runtimeExecutable": "npm",
      "runtimeArgs": ["run-script", "dev"]
    },
    {
      // Anexa a um processo iniciado com: node --inspect=9229 app.js
      "type": "node",
      "request": "attach",
      "name": "Anexar (9229)",
      "port": 9229
    },
    {
      "type": "python",
      "request": "launch",
      "name": "Python: arquivo atual",
      "program": "${file}"
    }
  ]
}
```

### Segurança: confiar no launch.json

Um `launch.json` vem do repositório e pode executar qualquer programa. Na primeira vez que você inicia uma configuração dele, o Agzos Code mostra o conteúdo e pergunta se você confia. A confiança vale para aquela pasta e aquele conteúdo: **se o arquivo mudar, a pergunta volta**. Nada é executado sem você apertar `F5`, `Ctrl+F5` ou um botão de iniciar.

![Pergunta de confiança do launch.json](img/executar-e-depurar/confianca.png)

O inspector do Node escuta só em `127.0.0.1`, numa porta aleatória.

## TypeScript

Ao depurar um `.ts`, o Agzos Code escolhe, nesta ordem:

1. **tsx** instalado no projeto (`node_modules/tsx`) — roda com `node --import tsx`;
2. **ts-node** instalado no projeto — roda com `node -r ts-node/register`;
3. o próprio **Node.js 22.18+ / 23.6+**, que remove os tipos sozinho (no 22.6–22.17 com `--experimental-strip-types`).

Os pontos de interrupção são marcados no `.ts` e convertidos pelos **source maps**. Para código já compilado (ex.: `tsc` com `"sourceMap": true`), aponte `program` para o `.js` gerado e marque os pontos no `.ts`: o mapa (`.js.map` ao lado do arquivo ou embutido) é lido automaticamente.

Se nada disso estiver disponível, instale o tsx no projeto: `npm install --save-dev tsx`.

## Python

- `Ctrl+F5` (ou `F5`) num `.py` **executa** o arquivo com `python3` (`python`/`py` no Windows), com a saída no Console de Depuração.
- A **depuração passo a passo de Python ainda não está integrada**: o `F5` em Python executa sem pausar e avisa no console. Veja **Executar › Instalar Depuradores Adicionais…** para instalar o `debugpy`, o depurador oficial do Python.

## Instalar Depuradores Adicionais

**Executar › Instalar Depuradores Adicionais…** verifica o que existe no seu computador (Node.js, tsx/ts-node no projeto, Python e debugpy) e mostra como instalar o que falta, com comandos para **Windows, macOS e Linux**. Cada comando tem **Copiar** e, no seu sistema, **Executar no Terminal** (abre um terminal integrado com o comando). Depois de instalar, use **Verificar Novamente**. Se instalou o Node.js agora, feche e abra o Agzos Code para ele enxergar o novo PATH.

![Instalar Depuradores Adicionais](img/executar-e-depurar/instaladores.png)

## Problemas comuns

- **"Node.js não encontrado no PATH"**: instale o Node.js (veja acima) e reabra o Agzos Code.
- **O ponto ficou com contorno vazio**: o código daquela linha ainda não foi carregado, ou a linha não tem código executável. Ele é vinculado quando o arquivo carregar.
- **Não pausa em TypeScript**: confira se o projeto tem tsx/ts-node ou se o Node é 22.18+; em código compilado, ative `"sourceMap": true` no `tsconfig.json`.
- **Pasta remota (SSH)**: a depuração funciona só em pastas locais.
- **Executar Arquivo Ativo no Terminal** (no fim do menu Executar) continua disponível para rodar o arquivo direto no terminal integrado, onde o programa pode ler o teclado.
