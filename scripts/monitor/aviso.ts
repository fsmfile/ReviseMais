// O aviso do celular quando o Monitor comenta: título com o nome dele, texto na voz dele e o rosto da expressão certa.
// O service worker (public/sw-avisos.js) monta o ícone a partir de `papel` e `expressao`.
import { expressaoDoMonitor, NOME_DO_PAPEL } from '../../src/lib/mascote/expressoes.ts';

/** Um envio de aviso não espera mais que isto (o web-push derruba a conexão). */
export const LIMITE_AVISO_MS = 15_000;

export interface QuestaoComentada {
  id: string;
  materia: string;
  /** Pergunta liberada pelo dono: o Monitor respondeu só a pergunta (a questão já estava comentada). */
  soPergunta?: boolean;
}

export function cargaDoAviso(lista: QuestaoComentada[], appUrl: string) {
  const uma = lista.length === 1;
  const texto = !uma
    ? `Comentei ${lista.length} questões suas.`
    : lista[0].soPergunta
      ? `Respondi sua pergunta de ${lista[0].materia}.`
      : `Comentei sua questão de ${lista[0].materia}.`;
  return {
    titulo: NOME_DO_PAPEL.monitor,
    papel: 'monitor' as const,
    expressao: expressaoDoMonitor(uma ? 'comentou' : 'comentouVarias'),
    texto,
    url: `${appUrl}#/${uma ? `questao/${lista[0].id}` : 'questoes'}`,
    tag: 'monitor',
  };
}
