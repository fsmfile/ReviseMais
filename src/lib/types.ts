export type TipoRevisao = '48h' | '7d' | '2m' | '6m';

export interface Plano {
  id: string;
  nome: string;
  orgao: string | null;
  cor: string;
  ordem: number;
  pdf_path: string | null;
  data_prova: string | null;
  created_at?: string;
  /**
   * Concurso encerrado (a prova passou): o plano sai das abas, as revisões que só serviam a ele param de ser
   * cobradas e tudo fica no histórico (migração 0011). Null/ausente = plano ativo.
   */
  encerrado_em?: string | null;
  /** O que a pessoa contou da prova ao encerrar (pode ser preenchido ou corrigido depois). */
  resultado?: ResultadoProva | null;
  /** Revisões pendentes tiradas ao encerrar; voltam se o concurso for reaberto. */
  revisoes_guardadas?: Revisao[] | null;
}

/** Como foi a prova. Primeira pessoa nos rótulos ("Passei"), para não supor o gênero. */
export type SituacaoProva = 'aguardando' | 'aprovado' | 'nao_aprovado' | 'nao_fiz';

/** Placar de uma matéria na prova. */
export interface ProvaMateria {
  disciplina_id: string;
  /** Nome no dia do encerramento (a disciplina pode ser renomeada ou apagada depois). */
  nome: string;
  questoes: number | null;
  acertos: number | null;
}

export interface ResultadoProva {
  situacao: SituacaoProva;
  questoes: number | null;
  acertos: number | null;
  /** Nota ou pontuação final, como a banca divulgou. */
  nota: number | null;
  nota_corte: number | null;
  /** Texto livre: "123º", "123º de 4.500", "cadastro reserva". */
  colocacao: string | null;
  por_materia: ProvaMateria[];
  /** "O que funcionou e o que você faria diferente". */
  anotacoes: string | null;
  /** Prova ou gabarito (PDF ou foto) no armazenamento dos editais. */
  arquivo_path: string | null;
}

export interface Disciplina {
  id: string;
  plano_id: string;
  nome: string;
  ordem: number;
  /** Cor escolhida pelo usuário (null/ausente = padrão). */
  cor?: string | null;
}

export interface Assunto {
  id: string;
  disciplina_id: string;
  codigo: string | null;
  nome: string;
  nivel: number;
  ordem: number;
  cor?: string | null;
  /** Raiz do grupo de assuntos mesclados (o mesmo assunto em planos diferentes). Null/ausente = não mesclado ou é a raiz. */
  mesclado_em?: string | null;
}

/** Par de assuntos que a pessoa disse que não são iguais (não volta como sugestão de mesclagem). assunto_a < assunto_b. */
export interface ParDistinto {
  id: string;
  assunto_a: string;
  assunto_b: string;
}

export interface Estudo {
  id: string;
  assunto_id: string;
  data: string; // YYYY-MM-DD
  percentual: number | null;
  questoes: number | null;
  observacao: string | null;
}

export interface Revisao {
  id: string;
  estudo_id: string;
  assunto_id: string;
  tipo: TipoRevisao;
  data_prevista: string;
  concluida_em: string | null;
  percentual: number | null;
  questoes: number | null;
}

export type TipoEstudo = 'teoria' | 'questoes' | 'revisao' | 'lei_seca' | 'videoaula' | 'resumo' | 'simulado' | 'outro';

/** Uma sessão de estudo cronometrada (ou lançada à mão). */
export interface Sessao {
  id: string;
  plano_id: string | null;
  disciplina_id: string | null;
  assunto_id: string | null;
  materia: string;
  tipo: TipoEstudo;
  data: string; // YYYY-MM-DD
  inicio: string | null;
  duracao_seg: number;
  questoes: number | null;
  acertos: number | null;
  observacao: string | null;
}

export interface Dados {
  planos: Plano[];
  disciplinas: Disciplina[];
  assuntos: Assunto[];
  estudos: Estudo[];
  revisoes: Revisao[];
  sessoes: Sessao[];
  assuntos_distintos: ParDistinto[];
}

export type Tabela = keyof Dados;
