// Concursos encerrados: a prova passou, o plano sai das abas e vira histórico (como a pessoa estudou e como se saiu).
// Desenho em docs/superpowers/specs/2026-12-14-concurso-encerrado-design.md.
import { fontesDeEstudo, type Correlato, type MapaCorrelacoes } from './correlacao';
import { diasEntre, hoje } from './datas';
import { raizDe } from './revisoes';
import type { Assunto, Dados, Plano, ResultadoProva, Revisao, SituacaoProva } from './types';

export const estaEncerrado = (p: Pick<Plano, 'encerrado_em'>): boolean => !!p.encerrado_em;

/** Planos em andamento, na ordem das abas. */
export function planosAtivos(planos: Plano[]): Plano[] {
  return planos.filter((p) => !estaEncerrado(p)).sort((a, b) => a.ordem - b.ordem);
}

/** Concursos encerrados, do mais recente para o mais antigo (pela data da prova ou, sem ela, do encerramento). */
export function planosEncerrados(planos: Plano[]): Plano[] {
  const quando = (p: Plano) => p.data_prova ?? p.encerrado_em ?? '';
  return planos.filter(estaEncerrado).sort((a, b) => quando(b).localeCompare(quando(a)));
}

/** A prova já passou e o plano continua aberto: hora de perguntar se a pessoa quer encerrar. */
export function provaPassou(p: Plano, ref = hoje()): boolean {
  return !estaEncerrado(p) && !!p.data_prova && p.data_prova < ref;
}

/** Para os filtros que olham o passado (tempo, evolução, painel): ativos na ordem das abas, depois os encerrados. */
export function planosParaFiltro(planos: Plano[]): { plano: Plano; rotulo: string }[] {
  return [
    ...planosAtivos(planos).map((p) => ({ plano: p, rotulo: p.nome })),
    ...planosEncerrados(planos).map((p) => ({ plano: p, rotulo: `${p.nome} (encerrado)` })),
  ];
}

export const ROTULO_SITUACAO: Record<SituacaoProva, string> = {
  aguardando: 'Aguardando o resultado',
  aprovado: 'Passei',
  nao_aprovado: 'Não passei',
  nao_fiz: 'Não fiz a prova',
};

/**
 * Correlações só entre planos ativos: é o que aparece na tela (etiquetas de "outro edital", Comparar, sugestões de
 * mesclagem). O "estudado via outro plano" continua usando o mapa completo, porque o estudo de um concurso
 * encerrado ainda vale para os outros.
 */
export function semEncerrados(c: MapaCorrelacoes, d: Pick<Dados, 'planos' | 'disciplinas' | 'assuntos'>): MapaCorrelacoes {
  const fechados = new Set(d.planos.filter(estaEncerrado).map((p) => p.id));
  if (!fechados.size) return c;
  const planoDaDisc = new Map(d.disciplinas.map((x) => [x.id, x.plano_id]));
  const discDoAssunto = new Map(d.assuntos.map((x) => [x.id, x.disciplina_id]));
  const limpar = (m: Map<string, Correlato[]>, plano: (k: string) => string | undefined) => {
    const r = new Map<string, Correlato[]>();
    for (const [k, l] of m) {
      if (fechados.has(plano(k) ?? '')) continue;
      const ficam = l.filter((x) => !fechados.has(x.plano.id));
      if (ficam.length) r.set(k, ficam);
    }
    return r;
  };
  return {
    disciplinas: limpar(c.disciplinas, (k) => planoDaDisc.get(k)),
    assuntos: limpar(c.assuntos, (k) => planoDaDisc.get(discDoAssunto.get(k) ?? '')),
  };
}

type DadosUso = Pick<Dados, 'disciplinas' | 'assuntos' | 'estudos'>;

/**
 * Assuntos de planos encerrados que ainda servem a um plano ativo e por isso continuam com as revisões: estão no
 * mesmo grupo mesclado de um assunto ativo, ou são de onde vem o estudo de um assunto ativo ("via" outro plano,
 * `fontesDeEstudo`). `encerrados`: ids dos planos tratados como encerrados. `correlacoes`: o mapa completo.
 */
export function assuntosEmUso(d: DadosUso, correlacoes: MapaCorrelacoes, encerrados: ReadonlySet<string>): Set<string> {
  const planoDaDisc = new Map(d.disciplinas.map((x) => [x.id, x.plano_id]));
  const porId = new Map(d.assuntos.map((a) => [a.id, a]));
  const raiz = (id: string) => raizDe(porId, id);
  const fechado = (a: Assunto) => encerrados.has(planoDaDisc.get(a.disciplina_id) ?? '');
  const ultimo = new Map<string, string>();
  for (const e of d.estudos) {
    const r = raiz(e.assunto_id);
    if (!ultimo.has(r) || e.data > ultimo.get(r)!) ultimo.set(r, e.data);
  }
  const ativos = d.assuntos.filter((a) => !fechado(a)).map((a) => a.id);
  const usados = new Set(ativos.map(raiz));
  for (const f of fontesDeEstudo(ativos, correlacoes, (id) => ultimo.get(raiz(id))).values()) usados.add(raiz(f.id));
  return new Set(d.assuntos.filter((a) => fechado(a) && usados.has(raiz(a.id))).map((a) => a.id));
}

/** Revisões pendentes de assuntos de planos encerrados que não servem mais a nenhum plano ativo. */
export function revisoesSemUso(
  d: DadosUso & Pick<Dados, 'revisoes'>,
  correlacoes: MapaCorrelacoes,
  encerrados: ReadonlySet<string>,
): Revisao[] {
  if (!encerrados.size) return [];
  const planoDaDisc = new Map(d.disciplinas.map((x) => [x.id, x.plano_id]));
  const fechados = new Set(d.assuntos.filter((a) => encerrados.has(planoDaDisc.get(a.disciplina_id) ?? '')).map((a) => a.id));
  const candidatas = d.revisoes.filter((r) => !r.concluida_em && fechados.has(r.assunto_id));
  if (!candidatas.length) return [];
  const emUso = assuntosEmUso(d, correlacoes, encerrados);
  return candidatas.filter((r) => !emUso.has(r.assunto_id));
}

/** Plano de cada revisão (pelo assunto), para guardar cada uma no concurso dela. */
export function revisoesPorPlano(d: Pick<Dados, 'disciplinas' | 'assuntos'>, revisoes: Revisao[]): Map<string, Revisao[]> {
  const planoDaDisc = new Map(d.disciplinas.map((x) => [x.id, x.plano_id]));
  const discDoAssunto = new Map(d.assuntos.map((x) => [x.id, x.disciplina_id]));
  const m = new Map<string, Revisao[]>();
  for (const r of revisoes) {
    const p = planoDaDisc.get(discDoAssunto.get(r.assunto_id) ?? '');
    if (p) m.set(p, [...(m.get(p) ?? []), r]);
  }
  return m;
}

/**
 * Revisões guardadas que voltam ao reabrir o concurso: só as de assuntos e estudos que ainda existem e de grupos
 * sem revisão pendente agora (se a pessoa estudou o assunto de novo em outro plano, vale o ciclo novo).
 */
export function revisoesParaReabrir(d: Pick<Dados, 'assuntos' | 'estudos' | 'revisoes'>, plano: Plano): Revisao[] {
  const guardadas = plano.revisoes_guardadas ?? [];
  if (!guardadas.length) return [];
  const porId = new Map(d.assuntos.map((a) => [a.id, a]));
  const raiz = (id: string) => raizDe(porId, id);
  const estudos = new Set(d.estudos.map((e) => e.id));
  const existentes = new Set(d.revisoes.map((r) => r.id));
  const comPendente = new Set(d.revisoes.filter((r) => !r.concluida_em).map((r) => raiz(r.assunto_id)));
  return guardadas.filter(
    (r) => porId.has(r.assunto_id) && estudos.has(r.estudo_id) && !existentes.has(r.id) && !comPendente.has(raiz(r.assunto_id)),
  );
}

export interface Placar {
  questoes: number;
  acertos: number;
  /** Percentual com uma casa decimal. */
  pct: number;
}

export function placarDe(questoes: number | null | undefined, acertos: number | null | undefined): Placar | null {
  if (questoes == null || acertos == null || questoes <= 0 || acertos < 0 || acertos > questoes) return null;
  return { questoes, acertos, pct: Math.round((acertos / questoes) * 1000) / 10 };
}

/** Placar da prova: o total informado ou, sem ele, a soma das matérias preenchidas. */
export function placarDaProva(r: ResultadoProva | null | undefined): Placar | null {
  if (!r) return null;
  const direto = placarDe(r.questoes, r.acertos);
  if (direto) return direto;
  const ms = (r.por_materia ?? []).filter((m) => placarDe(m.questoes, m.acertos));
  if (!ms.length) return null;
  return placarDe(
    ms.reduce((s, m) => s + m.questoes!, 0),
    ms.reduce((s, m) => s + m.acertos!, 0),
  );
}

export function resultadoVazio(situacao: SituacaoProva = 'aguardando'): ResultadoProva {
  return { situacao, questoes: null, acertos: null, nota: null, nota_corte: null, colocacao: null, por_materia: [], anotacoes: null, arquivo_path: null };
}

export interface ResumoMateria {
  disciplina_id: string;
  nome: string;
  /** Tempo cronometrado na matéria até a prova. */
  segundos: number;
  assuntos: number;
  estudados: number;
  /** Média de acertos registrada nos estudos e revisões até a prova. */
  media: number | null;
  registros: number;
  /** Como foi na prova (se a pessoa informou). */
  prova: Placar | null;
}

export interface ResumoConcurso {
  /** Desde quando: a criação do plano ou o primeiro registro, o que vier antes. */
  inicio: string | null;
  /** Até quando conta: o dia da prova (ou do encerramento). */
  fim: string;
  /** Dias de preparação (de `inicio` a `fim`). */
  dias: number | null;
  /** Dias com algum estudo, revisão ou sessão cronometrada. */
  diasEstudados: number;
  segundos: number;
  assuntos: number;
  estudados: number;
  estudos: number;
  revisoes: number;
  revisoesNoPrazo: number;
  media: number | null;
  materias: ResumoMateria[];
}

const media = (l: number[]) => (l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : null);

/**
 * Como a pessoa estudou para o concurso, contando só o que aconteceu até o dia da prova. Estudo e revisão feitos num
 * assunto mesclado de outro plano contam aqui (é o mesmo conteúdo); "estudado" vale também via outro plano.
 */
export function resumoDoConcurso(d: Dados, planoId: string, correlacoes: MapaCorrelacoes, ref = hoje()): ResumoConcurso {
  const plano = d.planos.find((p) => p.id === planoId);
  const fim = plano?.data_prova ?? plano?.encerrado_em ?? ref;
  const ate = (data: string) => data <= fim;
  const discs = d.disciplinas.filter((x) => x.plano_id === planoId).sort((a, b) => a.ordem - b.ordem);
  const discIds = new Set(discs.map((x) => x.id));
  const porId = new Map(d.assuntos.map((a) => [a.id, a]));
  const raiz = (id: string) => raizDe(porId, id);
  const meus = d.assuntos.filter((a) => discIds.has(a.disciplina_id));
  // Grupo (raiz) -> matéria deste plano: o registro feito num assunto mesclado de outro plano cai na matéria daqui.
  const discDaRaiz = new Map<string, string>();
  for (const a of meus) if (!discDaRaiz.has(raiz(a.id))) discDaRaiz.set(raiz(a.id), a.disciplina_id);

  const estudos = d.estudos.filter((e) => ate(e.data) && discDaRaiz.has(raiz(e.assunto_id)));
  const feitas = d.revisoes.filter((r) => r.concluida_em && ate(r.concluida_em) && discDaRaiz.has(raiz(r.assunto_id)));
  const sessoes = d.sessoes.filter((s) => s.plano_id === planoId && ate(s.data));

  const ultimo = new Map<string, string>();
  for (const e of d.estudos) {
    if (!ate(e.data)) continue;
    const r = raiz(e.assunto_id);
    if (!ultimo.has(r) || e.data > ultimo.get(r)!) ultimo.set(r, e.data);
  }
  const fontes = fontesDeEstudo(
    meus.map((a) => a.id),
    correlacoes,
    (id) => ultimo.get(raiz(id)),
  );

  const pcts = new Map<string, number[]>();
  const anotar = (assuntoId: string, p: number | null) => {
    if (p == null) return;
    const disc = discDaRaiz.get(raiz(assuntoId))!;
    pcts.set(disc, [...(pcts.get(disc) ?? []), p]);
  };
  for (const e of estudos) anotar(e.assunto_id, e.percentual);
  for (const r of feitas) anotar(r.assunto_id, r.percentual);
  const seg = new Map<string, number>();
  for (const s of sessoes) if (s.disciplina_id) seg.set(s.disciplina_id, (seg.get(s.disciplina_id) ?? 0) + s.duracao_seg);

  const naProva = new Map((plano?.resultado?.por_materia ?? []).map((m) => [m.disciplina_id, m]));
  const materias: ResumoMateria[] = discs.map((disc) => {
    const as = meus.filter((a) => a.disciplina_id === disc.id);
    const l = pcts.get(disc.id) ?? [];
    const pm = naProva.get(disc.id);
    return {
      disciplina_id: disc.id,
      nome: disc.nome,
      segundos: seg.get(disc.id) ?? 0,
      assuntos: as.length,
      estudados: as.filter((a) => fontes.has(a.id)).length,
      media: media(l),
      registros: l.length,
      prova: pm ? placarDe(pm.questoes, pm.acertos) : null,
    };
  });
  // Matéria da prova cuja disciplina foi apagada depois: continua no histórico com o nome guardado.
  for (const m of naProva.values())
    if (!discIds.has(m.disciplina_id))
      materias.push({ disciplina_id: m.disciplina_id, nome: m.nome, segundos: 0, assuntos: 0, estudados: 0, media: null, registros: 0, prova: placarDe(m.questoes, m.acertos) });

  const dias = new Set([...estudos.map((e) => e.data), ...feitas.map((r) => r.concluida_em!), ...sessoes.map((s) => s.data)]);
  const primeiro = [...dias].sort()[0];
  const criado = plano?.created_at?.slice(0, 10);
  const inicio = [primeiro, criado].filter((x): x is string => !!x && x <= fim).sort()[0] ?? null;
  return {
    inicio,
    fim,
    dias: inicio ? diasEntre(inicio, fim) : null,
    diasEstudados: dias.size,
    segundos: sessoes.reduce((s, x) => s + x.duracao_seg, 0),
    assuntos: meus.length,
    estudados: meus.filter((a) => fontes.has(a.id)).length,
    estudos: estudos.length,
    revisoes: feitas.length,
    revisoesNoPrazo: feitas.filter((r) => r.concluida_em! <= r.data_prevista).length,
    media: media([...pcts.values()].flat()),
    materias,
  };
}
