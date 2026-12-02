---
title: Console de Depuração
category: Executar e Depurar
order: 51
---

# Console de Depuração

O **Console de Depuração** é a aba **CONSOLE DE DEPURAÇÃO** do painel inferior, ao lado de Terminal, Portas, Output e Problemas. Ele mostra a saída do programa iniciado por **Executar › Iniciar Depuração** (`F5`) ou **Executar Sem Depuração** (`Ctrl+F5`) e permite avaliar expressões JavaScript no programa em depuração.

![Console de Depuração avaliando expressões](img/console-de-depuracao/repl.png)

## Como abrir

- Ele abre sozinho quando uma sessão começa.
- **Ver › Console de Depuração**, ou a paleta (`Ctrl+Shift+P`) › *Exibir: Console de Depuração*.
- Clique na aba **CONSOLE DE DEPURAÇÃO** do painel inferior (`` Ctrl+` `` mostra/oculta o painel).

## O que aparece

| Linha | Origem |
|---|---|
| **Depurando: nome** / **Executando: nome** | Início de cada sessão, seguido do comando usado |
| Texto normal | Saída padrão do programa (`console.log`, `print`, `process.stdout.write`) |
| Texto em vermelho | Erros (`console.error`, `stderr`, exceções e falhas ao iniciar) |
| Texto cinza | Avisos do Agzos Code (ex.: "Processo encerrado com código 0.") |
| Mensagens de pontos de log | Saem aqui sem pausar o programa |

As mensagens internas do inspector do Node ("Debugger listening…", "Debugger attached.") são escondidas. O botão **Limpar Console** (ícone ⦸ no cabeçalho do painel, visível nesta aba) apaga o conteúdo.

## Avaliar expressões (REPL)

Com uma sessão de **depuração** ativa, digite na linha de baixo (marcada com `›`) e aperte **Enter**:

- **Programa pausado:** a expressão é avaliada **no nível selecionado na Pilha de Chamadas** — você enxerga as variáveis locais daquela função. Clique em outro item da pilha para avaliar em outro nível.
- **Programa rodando:** a expressão é avaliada no escopo global do processo.

Exemplos:

```js
total                       // valor de uma variável local
pedido.itens.length         // propriedades
pedido.itens.map(i => i.preco)   // chamadas e funções
JSON.stringify(config, null, 2)
total = 0                   // altera o valor (vale para o programa)
```

Resultados que são objetos, arrays, `Map`, `Set` ou funções aparecem com uma **seta**: clique para expandir e navegar pelas propriedades, como na seção Variáveis. Erros (ex.: `x is not defined`) aparecem em vermelho.

> Cuidado: a expressão roda de verdade no seu programa. Chamar funções ou atribuir valores muda o estado dele.

## Teclas

| Tecla | Ação |
|---|---|
| `Enter` | Avalia a expressão |
| `Shift+Enter` | Nova linha (expressões de várias linhas) |
| `Tab` ou `Ctrl+Espaço` | Autocompletar: variáveis do escopo e propriedades depois de `.` |
| `↑` / `↓` na lista de sugestões | Escolhe a sugestão; `Enter`/`Tab` aceita, `Esc` fecha |
| `↑` / `↓` sem sugestões | Histórico das expressões já avaliadas |

O autocompletar é simples: depois de um ponto (`pessoa.`), ele lista as propriedades do objeto; sem ponto, as variáveis do escopo pausado e as globais. Para não causar efeitos colaterais, a sugestão não executa getters nem funções.

## Limitações

- Na **Execução Sem Depuração** e em programas **Python**, o console mostra a saída, mas não avalia expressões.
- O console não envia texto para a entrada padrão (`stdin`) do programa. Para programas interativos, use **Executar › Executar Arquivo Ativo no Terminal**.
- Cores ANSI não são interpretadas: o Agzos Code pede ao programa saída sem cores (`NO_COLOR=1`, `FORCE_COLOR=0`).
- São mantidas as últimas 5.000 linhas.

Veja também: [Executar e Depurar](executar-e-depurar.md).
