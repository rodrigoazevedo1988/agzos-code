---
title: Clonar repositórios do GitHub
category: Git & GitHub
order: 10
---

# Clonar repositórios do GitHub

Com uma conta GitHub conectada, o Agzos Code lista **todos** os repositórios que você pode acessar — os seus, os de organizações das quais você participa e aqueles em que você é colaborador, privados ou públicos. Você busca, escolhe e clona sem precisar abrir o GitHub para copiar a URL.

![Diálogo Clonar repositório com a lista de repositórios](img/github-clonar/lista.png)

## Onde abrir

Qualquer um destes caminhos abre o mesmo diálogo **Clonar repositório**:

- **Tela de boas-vindas** → botão **Clonar Repo**.
- **Paleta de comandos** (`Ctrl+Shift+P` / `Cmd+Shift+P`) → **Git: Clonar Repositório…**.
- **Painel Git** (barra lateral) → menu **⋯** → **Clonar repositório…**, ou o botão **Clonar repositório** quando a pasta aberta não é um repositório.

## Passo a passo

1. **Escolha a conta.** No campo **Conta GitHub**, selecione a conta conectada. A conta padrão já vem marcada. Ao trocar de conta, a lista é recarregada.
2. **Encontre o repositório.** A lista começa pelos atualizados mais recentemente. Digite na busca para filtrar na hora por **nome**, **dono** ou **descrição** (a busca ignora maiúsculas e acentos, e aceita várias palavras).
3. **Selecione.** Clique no repositório (ou use `↑`/`↓` na busca e `Enter`). A **URL do repositório** é preenchida sozinha.
4. **Escolha a pasta de destino** em **Escolher…**. Logo abaixo aparece o caminho que será criado, por exemplo `…/projetos/meu-repo`.
5. Clique em **Clonar** (ou `Ctrl+Enter` / `Cmd+Enter`). A barra mostra o progresso e, ao terminar, a pasta clonada abre no editor.

![Repositório escolhido, pronto para clonar](img/github-clonar/escolhido.png)

Atalho: **dê dois cliques** em um repositório (ou aperte `Enter` de novo sobre o já selecionado). Se a pasta de destino já estiver escolhida, o clone começa; se não, abre a escolha de pasta.

## Filtros e ordenação

- **Todos / Privados / Públicos / Forks / Arquivados** — os botões logo abaixo da busca. O número ao lado de cada um mostra quantos repositórios correspondem à busca atual.
- **Dono** — limite a lista à sua conta ou a uma organização. Cada opção mostra quantos repositórios ela tem.
- **Ordenar** — **Atualizados recentemente** (padrão), **Nome (A–Z)** ou **Mais estrelas**.

Cada item mostra `dono/nome`, o selo **Privado** ou **Público**, os selos **Fork** e **Arquivado** quando for o caso, a descrição, a linguagem principal, as estrelas e quando foi atualizado pela última vez (passe o mouse na data para ver o dia e a hora exatos).

Com muitos repositórios, a lista mostra os 300 primeiros resultados; refine a busca ou os filtros para encontrar o restante.

## Atualizar a lista

A lista de cada conta fica guardada por **5 minutos**, para abrir o diálogo de novo sem esperar. Criou um repositório agora há pouco ou recebeu acesso a um novo? Clique no botão **Atualizar** (ícone de setas, ao lado da ordenação) para buscar de novo no GitHub. A linha abaixo da lista diz quantos repositórios existem e há quanto tempo a lista foi carregada.

## Colar uma URL

A lista é um atalho; o campo **URL do repositório** continua aceitando qualquer endereço:

- `https://github.com/org/repo.git`
- `git@github.com:org/repo.git` (SSH, usa as suas chaves)
- repositórios de outros serviços (GitLab, Bitbucket, servidor próprio)

Ao colar uma URL que não está na lista, o Agzos Code escolhe a conta automaticamente (a conta cujo login é o dono do repositório ou a conta padrão).

## Sem conta conectada

Sem conta GitHub, o diálogo mostra só a URL e a pasta, com o link **Conecte uma conta GitHub**, que abre **Configurações → Git & GitHub**. Lá, cole um *Personal Access Token* e clique em **Adicionar conta**.

## Dúvidas comuns

**Só aparecem repositórios públicos.**
O token da conta não tem o escopo `repo`. O diálogo mostra um aviso amarelo explicando isso. Para corrigir:

1. Abra [github.com/settings/tokens](https://github.com/settings/tokens) e gere um token *classic* com os escopos `repo` e `read:user`.
2. Em **Configurações → Git & GitHub**, adicione o novo token (a conta é atualizada, não duplicada).
3. Volte ao diálogo e clique em **Atualizar**.

**Uso um token *fine-grained* e falta repositório.**
Tokens *fine-grained* só enxergam os repositórios escolhidos na criação do token e, para organizações, precisam ser aprovados pela organização. Edite o token no GitHub, dê acesso de leitura a **Metadata** e **Contents** nos repositórios desejados e clique em **Atualizar**.

**Falta um repositório de uma organização.**
Algumas organizações bloqueiam tokens até que um administrador os aprove (ou exigem SSO). No GitHub, em **Settings → Applications/Tokens**, autorize o token para a organização.

**"Token da conta … inválido" ou "O GitHub recusou listar os repositórios".**
O token expirou, foi revogado ou não tem permissão. Use **Abrir Configurações → Git & GitHub** (aparece junto do erro), adicione um token novo e clique em **Tentar de novo**.

**"Limite de requisições do GitHub atingido".**
Aguarde alguns minutos. A lista em cache continua disponível durante 5 minutos sem novas requisições.

**O token fica exposto?**
Não. O token fica no cofre do sistema e é usado só pelo processo principal do aplicativo; a interface recebe apenas os dados públicos dos repositórios. Ele também não é gravado no `.git/config` do repositório clonado.

**Clonei com a conta errada.**
No painel Git, use **⋯ → Conta GitHub do repositório…** para trocar a conta associada.
