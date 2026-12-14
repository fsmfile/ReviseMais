// Vade Mecum dentro do EstudeMais (docs do Tô Advogando: vade-nativo-no-estudemais).
// A página do Vade (/vade-mecum/so-vade) abre numa janela interna do mesmo endereço; os dois conversam por postMessage.
import type { Dados } from './types';

/** Deve ser igual a `src/vade/edital.ts` do repositório do Tô Advogando. */
export interface EditalDoAnfitriao {
  planos: { nome: string; disciplinas: { nome: string; assuntos: string[] }[] }[];
}

/** Página do Vade, relativa à base do app (funciona também em subpasta). */
export const PAGINA_VADE = './vade-mecum/so-vade?anfitriao=estudemais#/vade';

/** Mensagens da janela do Vade para o EstudeMais. */
export type MensagemDoVade = { tipo: 'vade:pronto' } | { tipo: 'vade:titulo'; titulo: string } | { tipo: 'vade:no-inicio'; noInicio: boolean };

/**
 * Palavras que marcam uma disciplina jurídica (sem acento, sem diferença de maiúsculas, no começo de uma palavra).
 * Fácil de aumentar: é só acrescentar aqui. "lei" só vale como palavra inteira ("lei", "leis"), para não pegar "leitura".
 */
const PALAVRAS_JURIDICAS = ['direito', 'legislacao', 'lei', 'leis', 'etica', 'estatuto', 'codigo', 'regimento'];

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const ehJuridica = (nome: string) => semAcento(nome).split(/[^a-z0-9]+/).some((p) => PALAVRAS_JURIDICAS.some((j) => (j === 'lei' || j === 'leis' ? p === j : p.startsWith(j))));

type DadosDoEdital = Pick<Dados, 'planos' | 'disciplinas'> & Partial<Pick<Dados, 'assuntos'>>;

const disciplinasJuridicas = (dados: DadosDoEdital) => {
  const planos = new Set(dados.planos.map((p) => p.id));
  return dados.disciplinas.filter((d) => planos.has(d.plano_id) && ehJuridica(d.nome));
};

/** A pessoa estuda Direito? (algum plano com pelo menos uma disciplina jurídica) */
export function temDireito(dados: DadosDoEdital): boolean {
  return disciplinasJuridicas(dados).length > 0;
}

/** Mesmos limites do Vade (`LIMITES_DO_EDITAL` em src/vade/edital.ts do Tô Advogando): passou deles, corta em vez de o Vade recusar o edital. */
const LIMITES = { planos: 20, disciplinas: 100, assuntos: 300, letras: 1000 };
const cortar = (s: string) => s.slice(0, LIMITES.letras);

/** Só os textos do edital dos planos jurídicos: nome do plano, das disciplinas e dos assuntos. Nada sai do aparelho além disso. */
export function editalParaVade(dados: DadosDoEdital): EditalDoAnfitriao {
  const juridicas = disciplinasJuridicas(dados);
  const assuntos = dados.assuntos ?? [];
  return {
    planos: dados.planos
      .map((p) => ({
        nome: cortar(p.nome),
        disciplinas: juridicas
          .filter((d) => d.plano_id === p.id)
          .sort((a, b) => a.ordem - b.ordem)
          .slice(0, LIMITES.disciplinas)
          .map((d) => ({
            nome: cortar(d.nome),
            assuntos: assuntos
              .filter((a) => a.disciplina_id === d.id)
              .sort((a, b) => a.ordem - b.ordem)
              .slice(0, LIMITES.assuntos)
              .map((a) => cortar(a.nome)),
          })),
      }))
      .filter((p) => p.disciplinas.length > 0)
      .slice(0, LIMITES.planos),
  };
}

/** Lê uma mensagem vinda da janela do Vade; recusa o que não veio dela, do mesmo endereço, ou não tem o formato combinado. */
export function lerMensagemDoVade(e: Pick<MessageEvent, 'origin' | 'source' | 'data'>, janela: Window | null | undefined, origem: string): MensagemDoVade | null {
  if (!janela || e.origin !== origem || e.source !== janela) return null;
  const d = e.data as { tipo?: unknown; titulo?: unknown; noInicio?: unknown } | null;
  if (!d || typeof d !== 'object') return null;
  if (d.tipo === 'vade:pronto') return { tipo: 'vade:pronto' };
  if (d.tipo === 'vade:titulo' && typeof d.titulo === 'string') return { tipo: 'vade:titulo', titulo: d.titulo.slice(0, 200) };
  if (d.tipo === 'vade:no-inicio' && typeof d.noInicio === 'boolean') return { tipo: 'vade:no-inicio', noInicio: d.noInicio };
  return null;
}

/**
 * A janela abriu mesmo a página do Vade? (o título é "Vade Mecum" e ela tem o elemento raiz `#app`). A página de erro que o repasse da
 * Vercel devolve com o Tô Advogando fora do ar não tem os dois. Sem acesso ao documento (null), não dá para dizer: devolve true e a
 * janela segue esperando o `vade:pronto`.
 */
export function paginaEhDoVade(doc: Pick<Document, 'title' | 'getElementById'> | null | undefined): boolean {
  if (!doc) return true;
  return doc.title === 'Vade Mecum' && doc.getElementById('app') !== null;
}

/** Quanto a janela do Vade perde de altura quando a barra do cronômetro (fixa, por cima) está na tela: a altura dela, a folga de baixo (12 px) e um respiro. */
export function alturaDescontadaDoCronometro(alturaDaBarra: number | null): number {
  return alturaDaBarra === null ? 0 : Math.round(alturaDaBarra) + 12 + 4;
}
