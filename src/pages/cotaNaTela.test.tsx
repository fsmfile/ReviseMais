// A cota do Monitor nas telas: só aparece com limite, e a questão que ficou para o mês seguinte diz isso no lugar de prometer comentário.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CotaDoMonitor } from '../lib/cotaMonitor';
import type { PedidoRevisao } from '../lib/pedidosRevisao';
import type { Questao as TQuestao } from '../lib/questoes';
import { montarQuestao, rascunhoVazio } from '../lib/rascunhoQuestao';

const tela = vi.hoisted(() => ({ estado: {} as Record<string, unknown> }));
vi.mock('../lib/questoesStore', () => ({ useQuestoes: () => tela.estado }));
vi.mock('../components/AvisoDoMonitor', () => ({ AvisoDoMonitor: () => <p>AVISO-NO-CELULAR</p> }));

import { Questao } from './Questao';
import { Questoes } from './Questoes';

const cota: CotaDoMonitor = { garantidas: 3, bonus: 3, usadas: 5, restam: 1, volta_em: '2027-01-01' };
const questao = (id: string, dia: number): TQuestao => ({
  ...montarQuestao({ ...rascunhoVazio(), materia: 'Direito Penal', texto: 'Qual é o prazo?\na) Dez dias\nb) Vinte dias', gabarito: 'A', pergunta: 'E se for idoso?' })!,
  id,
  protocolo: `EM-${id}`,
  status: 'pendente',
  comentario_monitor: null,
  comentada_em: null,
  lida_em: null,
  criada_em: `2026-12-0${dia}T10:00:00Z`,
  atualizada_em: `2026-12-0${dia}T10:00:00Z`,
});
const liberada: PedidoRevisao = { id: 'r', questao_id: 'q2', alvo: 'questao', situacao: 'liberada', pedida_em: '2026-12-05T10:00:00Z', recado: null, atendida_em: null };
const estado = (extra: Record<string, unknown> = {}) => {
  tela.estado = { questoes: [questao('q2', 2), questao('q1', 1)], aprendizados: [], revisoes: [], podeRepetir: false, cota: null, carregando: false, erro: null, semTabelas: false, novas: 0, ...extra };
};
const lista = () => renderToStaticMarkup(<Questoes />);
const uma = (id: string) => renderToStaticMarkup(<Questao id={id} />);

describe('a cota do Monitor nas telas', () => {
  beforeEach(() => estado());

  it('sem limite (cobrança desligada), nada muda', () => {
    expect(lista()).not.toMatch(/neste mês|próximo mês|plano/);
    expect(uma('q2')).toContain('Aguardando o Monitor');
    expect(uma('q2')).not.toMatch(/próximo mês|plano/);
  });
  it('com limite: a conta do mês em cima da lista, e o selo só na que passou', () => {
    estado({ cota });
    expect(lista()).toContain('Comentários do Monitor neste mês: 5 de 6 (3 do seu plano e 3 de bônus temporário).');
    expect(lista().match(/Aguardando o próximo mês/g)).toHaveLength(1);
  });
  it('a que passou da cota diz quando a fila volta, sem prometer comentário nem aviso no celular; ainda pode editar', () => {
    estado({ cota });
    const h = uma('q2');
    expect(h).toContain('a andar em 1º de janeiro');
    expect(h).toContain('Aguardando o próximo mês');
    expect(h).toContain('Editar');
    expect(h).not.toMatch(/passa pelas questões de tempos em tempos|AVISO-NO-CELULAR|responde junto com o comentário|Aguardando o Monitor/);
  });
  it('a que cabe na cota segue como sempre', () => {
    estado({ cota });
    const h = uma('q1');
    expect(h).toContain('passa pelas questões de tempos em tempos');
    expect(h).toContain('AVISO-NO-CELULAR');
    expect(h).not.toContain('próximo mês');
  });
  it('liberada pelo dono não ocupa a vaga: as duas vão', () => {
    estado({ cota, revisoes: [liberada] });
    expect(lista()).not.toContain('Aguardando o próximo mês');
  });
  it('plano sem comentários: diz isso, também para quem ainda não cadastrou nada', () => {
    const nada = { ...cota, garantidas: 0, bonus: 0, usadas: 0, restam: 0 };
    estado({ cota: nada });
    expect(uma('q1')).toContain('O seu plano não inclui comentários do Monitor.');
    expect(uma('q1')).toContain('Guardada');
    estado({ cota: nada, questoes: [] });
    const h = lista();
    expect(h).toContain('O seu plano não inclui comentários do Monitor.');
    expect(h).not.toMatch(/comenta o que você escreveu|avisa no celular/);
  });
});
