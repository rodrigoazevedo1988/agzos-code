/**
 * Guia dos Módulos Agzos: conteúdo do painel de detalhe do modal "Módulos Agzos"
 * (modules-gallery.js). Puro (sem DOM), testável em Node.
 *
 * Por módulo: summary (o que faz), steps (como usar, em ordem), keys (atalhos),
 * commands (rótulos da paleta), settings (Configurações › Módulos Agzos),
 * help (página/âncora da Central de Ajuda) e shot (captura em src/renderer/help/img/modulos/).
 * Módulo sem entrada aqui mostra só a descrição do registerModule().
 */

const shot = (id) => `img/modulos/${id}.png`;

export const MODULE_GUIDE = {
  broom: {
    summary: 'Remove chamadas de console, comentários comuns, imports não usados e código morto de arquivos JavaScript e TypeScript antes do deploy. Toda limpeza mostra um diff antes de gravar e pode ser desfeita.',
    steps: [
      'Abra um arquivo .js, .jsx, .ts ou .tsx.',
      'Rode "Agzos: Limpar Código de Produção (arquivo atual)" na paleta, ou clique com o botão direito no editor e escolha "Limpar código de produção".',
      'Revise o diff e clique em "Salvar e limpar".',
      'Para o projeto inteiro, abra o módulo e analise o workspace: marque os arquivos e clique em "Limpar selecionados".',
      'Mudou de ideia? Use "Desfazer" no aviso ou "Agzos: Desfazer última limpeza".',
    ],
    keys: [
      { keys: ['Ctrl', 'Shift', 'P'], label: 'Paleta de comandos (comandos "Agzos: Limpar…")' },
    ],
    commands: [
      'Agzos: Limpar Código de Produção (arquivo atual)',
      'Agzos: Limpar Código de Produção (workspace)',
      'Agzos: Desfazer última limpeza',
    ],
    settings: [
      { name: 'Regras', desc: 'Liga ou desliga cada limpeza: console, comentários, imports não usados e código morto.' },
      { name: 'Métodos de console mantidos', desc: 'Nunca remove os métodos listados (padrão: error, warn).' },
      { name: 'Contador na barra de status', desc: 'Mostra quantos itens a Vassoura removeria do arquivo atual.' },
    ],
    help: 'modulos#vassoura-de-producao',
    shot: shot('broom'),
  },
  envVault: {
    summary: 'Mostra os arquivos .env do projeto com os valores sempre mascarados, compara com o .env.example e bloqueia commits que levariam segredos para o repositório.',
    steps: [
      'Abra uma pasta que tenha arquivos .env.',
      'Abra o módulo pela lista ou com "Agzos: Abrir Cofre .env".',
      'Para ver um valor, segure o clique por meio segundo (ou segure Alt com o mouse sobre a linha). Ele volta a ser mascarado sozinho.',
      'Copie, edite, adicione ou remova chaves direto no cartão do arquivo.',
      'Gere o .env.example pelo cartão do arquivo. Se o Cofre avisar, adicione o .env ao .gitignore.',
      'Clique em "Instalar proteção pre-commit" para bloquear commits que levariam segredos.',
    ],
    keys: [
      { keys: ['Alt'], label: 'Segure com o mouse sobre a linha para revelar o valor' },
    ],
    commands: ['Agzos: Abrir Cofre .env', 'Agzos: Verificar segredos no stage'],
    settings: [
      { name: 'Bloquear commits com segredos', desc: 'Antes de commitar, verifica o stage e bloqueia se achar possíveis segredos.' },
      { name: 'Tempo de revelação', desc: 'Quantos segundos um valor revelado fica visível (3 a 120).' },
    ],
    help: 'modulos#cofre-env',
    shot: shot('envVault'),
  },
  snippets: {
    summary: 'Biblioteca de componentes Agzos (HTML + Tailwind) com miniatura. Insira com um clique ou arrastando para o editor; em arquivos .jsx e .tsx o HTML vira JSX.',
    steps: [
      'Abra o módulo pela lista ou com "Agzos: Abrir Snippets".',
      'Busque pelo nome ou filtre por categoria.',
      'Clique no card para inserir no cursor, ou arraste até a linha desejada.',
      'Para guardar o seu: selecione o código, clique com o botão direito e escolha "Salvar seleção como snippet".',
    ],
    keys: [],
    commands: ['Agzos: Abrir Snippets', 'Agzos: Salvar seleção como snippet', 'Agzos: Novo snippet'],
    settings: [],
    help: 'modulos#snippets',
    shot: shot('snippets'),
  },
  gitSlider: {
    summary: 'Linha do tempo do arquivo: commits do Git e versões do histórico local lado a lado, com diff em relação ao presente e restauração de qualquer versão.',
    steps: [
      'Abra um arquivo do projeto.',
      'Pressione Ctrl+Alt+H ou clique no relógio da barra das abas.',
      'Clique ou arraste pelos marcadores para ver o diff daquela versão com o presente.',
      'Use "Comparar com a anterior" para ver só o que mudou naquela versão.',
      'Clique em "Restaurar esta versão" para voltar o arquivo, ou pressione Esc para sair.',
    ],
    keys: [
      { keys: ['Ctrl', 'Alt', 'H'], label: 'Abrir ou fechar a linha do tempo' },
      { keys: ['←', '→'], label: 'Versão anterior ou seguinte' },
      { keys: ['Esc'], label: 'Voltar ao presente' },
    ],
    commands: ['Agzos: Linha do tempo do arquivo'],
    settings: [
      { name: 'Máximo de commits', desc: 'Quantos commits recentes do arquivo mostrar (10 a 2000).' },
      { name: 'Histórico local', desc: 'Guarda uma cópia a cada salvamento; limites por arquivo, por dias e de espaço total.' },
    ],
    help: 'modulos#agzos-git-slider',
    shot: shot('gitSlider'),
  },
  inlineErrors: {
    summary: 'Mostra a mensagem de erros e avisos no fim da própria linha, com a cor da severidade, sem precisar passar o mouse.',
    steps: [
      'Deixe o módulo habilitado.',
      'Abra um arquivo com erro ou aviso: a mensagem aparece no fim da linha.',
      'Passe o mouse sobre a linha para ler a mensagem inteira.',
      'Escolha quais severidades aparecem e se a mensagem fica só na linha do cursor.',
    ],
    keys: [],
    commands: [],
    settings: [
      { name: 'Severidades', desc: 'Quais aparecem na linha: error, warning e info.' },
      { name: 'Só na linha do cursor', desc: 'Mostra a mensagem apenas onde o cursor está.' },
    ],
    help: 'modulos#agzos-erros-na-linha',
    shot: shot('inlineErrors'),
  },
  prettyErrors: {
    summary: 'Deixa legíveis as mensagens do TypeScript e do JavaScript no hover e no painel Problemas: tipos longos quebrados e indentados, trechos de tipo realçados e link para a documentação do erro.',
    steps: [
      'Deixe o módulo habilitado.',
      'Passe o mouse sobre um erro sublinhado no editor.',
      'Leia os tipos já quebrados em linhas; o código do erro (ex.: TS2322) abre a documentação.',
    ],
    keys: [],
    commands: [],
    settings: [],
    help: 'modulos#agzos-erros-claros',
    shot: shot('prettyErrors'),
  },
  highlighter: {
    summary: 'Colore comentários pelo marcador do início: ! alerta, ? dúvida, TODO, * destaque e // riscado. Funciona com //, #, --, /* */ e <!-- --> conforme a linguagem.',
    steps: [
      'Escreva um comentário começando com um marcador, como "// ! cuidado aqui" ou "# TODO: revisar".',
      'O comentário ganha a cor do marcador na hora.',
      'Crie seus marcadores em Configurações, no formato MARCADOR=#cor.',
    ],
    keys: [],
    commands: [],
    settings: [
      { name: 'Marcadores e cores', desc: 'Lista "marcador=#cor" separada por vírgula (ex.: TODO=#FF9800, NOTE=#00BCD4).' },
    ],
    help: 'modulos#agzos-marca-texto',
    shot: shot('highlighter'),
  },
  formatter: {
    summary: '"Formatar Documento" usa o Prettier embutido em JS, TS, JSX, TSX, JSON, CSS, SCSS, LESS, HTML, Markdown e YAML, respeitando o .prettierrc do projeto. Nas demais linguagens, usa o formatador do editor.',
    steps: [
      'Abra um arquivo de uma das linguagens suportadas.',
      'Pressione Shift+Alt+F (ou "Formatar Documento" no menu do editor).',
      'Se o projeto tiver .prettierrc, .prettierrc.json ou .prettierrc.yaml, as regras dele valem.',
      'Para formatar ao salvar, ligue a opção da linguagem em Configurações.',
    ],
    keys: [
      { keys: ['Shift', 'Alt', 'F'], label: 'Formatar Documento' },
    ],
    commands: ['Formatar Documento'],
    settings: [
      { name: 'Formatar ao salvar', desc: 'Uma opção por linguagem: JavaScript, TypeScript, JSON, CSS, SCSS, LESS, HTML, Markdown e YAML.' },
    ],
    help: 'modulos#agzos-formatador',
    shot: shot('formatter'),
  },
  tree: {
    summary: 'Gera a árvore de pastas em texto para copiar, inserir no editor ou salvar em ARVORE.md. Respeita o .gitignore e vai até 5 mil entradas.',
    steps: [
      'Clique com o botão direito numa pasta do Explorer e escolha "Gerar árvore (Agzos Árvore)", ou use a paleta.',
      'Ajuste a profundidade e as opções (só pastas, arquivos ocultos, .gitignore).',
      'Copie, insira no cursor ou crie o ARVORE.md.',
    ],
    keys: [],
    commands: ['Agzos Árvore: Gerar árvore do projeto'],
    settings: [],
    help: 'modulos#agzos-arvore',
    shot: shot('tree'),
  },
  snap: {
    summary: 'Transforma o código selecionado numa imagem PNG com o tema do editor, fundo, moldura e números de linha, pronta para compartilhar.',
    steps: [
      'Selecione um trecho de código (sem seleção, vale o arquivo inteiro).',
      'Clique com o botão direito no editor e escolha "Agzos Snap: Capturar código", ou use a paleta.',
      'Ajuste fundo, moldura e números de linha na prévia.',
      'Clique em "Salvar PNG" ou copie a imagem.',
    ],
    keys: [],
    commands: ['Agzos Snap: Capturar código'],
    settings: [
      { name: 'Marca d\'água', desc: 'Marca "Agzos Code" ligada por padrão (pode ser desligada em cada captura).' },
    ],
    help: 'modulos#agzos-snap',
    shot: shot('snap'),
  },
  liveServer: {
    summary: 'Servidor local (127.0.0.1) que serve a pasta do projeto e recarrega o navegador a cada salvamento.',
    steps: [
      'Clique com o botão direito numa pasta ou num .html e escolha "Abrir com Agzos Ao Vivo", ou use a paleta.',
      'O navegador abre na página servida.',
      'Salve um arquivo: o navegador recarrega sozinho.',
      'Clique em "Ao Vivo" na barra de status para abrir de novo ou parar o servidor.',
    ],
    keys: [],
    commands: ['Agzos Ao Vivo: Abrir', 'Agzos Ao Vivo: Parar'],
    settings: [
      { name: 'Porta inicial', desc: 'Primeira porta tentada; se estiver ocupada, usa a próxima livre.' },
    ],
    help: 'modulos#agzos-ao-vivo',
    shot: shot('liveServer'),
  },
  sandbox: {
    summary: 'Pré-visualize componentes React e Next.js isolados, sem subir o projeto inteiro. Ainda em desenvolvimento.',
    steps: [],
    keys: [],
    commands: [],
    settings: [],
    help: 'modulos#em-breve',
    shot: null,
  },
};

export function guideFor(id) {
  return MODULE_GUIDE[id] || null;
}

/** Estado do módulo para filtro e selo: 'soon' | 'on' | 'off'. */
export function moduleState(def, enabled) {
  if (def?.comingSoon) return 'soon';
  return enabled ? 'on' : 'off';
}

export const STATE_LABELS = { on: 'Habilitado', off: 'Desabilitado', soon: 'Em breve' };

/**
 * Filtra a lista do modal. items: [{ def, state }]; filter: 'all' | 'on' | 'off' | 'soon'.
 * A busca olha nome, descrição e o resumo/comandos do guia, sem acento nem caixa.
 */
export function filterModules(items, { query = '', filter = 'all' } = {}) {
  const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return (items || []).filter(({ def, state }) => {
    if (filter !== 'all' && state !== filter) return false;
    if (!terms.length) return true;
    const g = guideFor(def.id);
    const hay = fold([def.label, def.description, g?.summary, ...(g?.commands || [])].join(' '));
    return terms.every((t) => hay.includes(t));
  });
}
