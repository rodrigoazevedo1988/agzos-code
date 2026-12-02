---
title: Explorer de arquivos
category: Projetos e pastas
order: 5
---

# Explorer de arquivos

O Explorer é a árvore de arquivos na barra lateral esquerda. Abra-o pelo primeiro ícone da barra de atividades ou com **Ctrl+Shift+E**. Ele mostra a pasta aberta na janela — no seu computador ou num servidor via SSH.

## Botões do cabeçalho

No topo do Explorer, ao lado de **EXPLORER**, ficam cinco botões:

| Botão | O que faz |
| --- | --- |
| **Novo Arquivo…** | Cria um arquivo na raiz da pasta aberta e já abre no editor. |
| **Nova Pasta…** | Cria uma pasta na raiz da pasta aberta. |
| **Atualizar Explorer** | Relê a pasta do disco (ou do servidor). Use quando um arquivo criado por outro programa ainda não apareceu. |
| **Expandir todas as pastas** | Abre todas as pastas e subpastas de uma vez. |
| **Recolher Pastas no Explorer** | Fecha todas as pastas, deixando só a raiz aberta. |

Os botões aparecem só quando o Explorer está visível (não aparecem na Busca, no Git ou nos Módulos).

Para criar, renomear ou excluir dentro de uma subpasta, clique com o botão direito no item e use o menu de contexto.

## Expandir e recolher

- **Uma pasta:** clique no nome ou na setinha (▸/▾). Clicar de novo fecha.
- **Tudo de uma vez:** botão **Expandir todas as pastas** ou, na paleta de comandos (**Ctrl+Shift+P**), **Explorer: Expandir Todas as Pastas**.
- **Fechar tudo:** botão **Recolher Pastas no Explorer** ou **Explorer: Recolher Todas as Pastas** na paleta.

### O que o "Expandir tudo" não abre

Para não travar a janela em projetos grandes, o "Expandir tudo":

- **Não desce em pastas pesadas** de dependências e ferramentas: `node_modules`, `vendor`, `bower_components`, `.venv`/`venv`, `__pycache__`, `.next`, `.nuxt`, `.cache`, `.turbo`, `.gradle`, `.idea`, `target`, `.git`, `.svn` e `.hg`. Elas continuam aparecendo na árvore, só ficam fechadas — clique nelas para abrir quando precisar.
- **Respeita `files.exclude`:** os nomes listados na configuração `files.exclude` (por padrão `.git`, `.svn`, `.hg`, `CVS`, `.DS_Store` e `Thumbs.db`) não aparecem nem são lidos.
- **Tem limite de segurança:** para em 12 níveis de profundidade, 1.500 pastas ou 30.000 itens. Quando chega no limite, um aviso explica que a expansão foi interrompida; o que já foi aberto continua aberto e você pode seguir pasta a pasta.

Se alguma pasta não puder ser lida (sem permissão, por exemplo), ela fica fechada e um aviso informa quantas falharam.

Num workspace com várias pastas, o "Expandir tudo" abre cada pasta do workspace e as subpastas de todas elas; os limites valem para o conjunto.

## Pastas remotas (SSH)

Com uma pasta aberta via SSH, o Explorer lê os arquivos do servidor pelo SFTP. Para a navegação ficar rápida mesmo com conexão lenta:

- **Uma ida ao servidor por pasta.** O tipo de cada item (arquivo ou pasta) vem junto com a listagem; só links simbólicos pedem uma consulta extra, feita em paralelo.
- **Subpastas pré-carregadas.** Ao abrir uma pasta, o Agzos já busca em segundo plano o conteúdo das subpastas dela (até 24 por vez). Quando você clica numa delas, ela abre na hora.
- **Confere em segundo plano.** Ao reabrir uma pasta já carregada, a árvore mostra o que já tinha e confere o servidor logo em seguida; se algo mudou, a lista é atualizada sozinha.
- **Abrir arquivo numa passada só.** O arquivo é aberto, medido e lido de uma vez, sem consultas separadas.
- **Expandir tudo em paralelo limitado.** No servidor, o "Expandir tudo" lê até 6 pastas ao mesmo tempo na mesma conexão, para não sobrecarregar o SSH.

### Dicas

- No servidor não há aviso automático de arquivos criados por outros programas (como no disco local). Se criou ou apagou algo pelo terminal, clique em **Atualizar Explorer** ou feche e abra a pasta.
- Prefira abrir a pasta do projeto (por exemplo `/var/www/meu-site`) em vez de `/` ou da home inteira: a árvore fica menor e o "Expandir tudo" chega ao fim sem bater no limite.
- Para achar um arquivo num projeto grande, use **Ctrl+P** (Quick Open) em vez de expandir tudo: a busca roda direto no servidor.
- Links simbólicos que apontam para fora da pasta aberta aparecem na árvore, mas abri-los é bloqueado por segurança.
- Se a conexão cair, a faixa de reconexão aparece no topo; depois de reconectar, use **Atualizar Explorer**.
