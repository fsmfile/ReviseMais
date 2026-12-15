import { describe, expect, it } from 'vitest';
import { lerComentarioMonitor } from '../../src/lib/questoes';
import { chaveTexto, textoDaMarca, validarItem, type Pendente } from './esquema';

const pendente: Pendente = { id: 'q1', materia: 'Penal', formato: 'multipla', alternativas: [{ letra: 'A', texto: 'x' }, { letra: 'B', texto: 'y' }] };
const item = () => ({
  questao_id: 'q1',
  user_id: 'u1',
  comentario: {
    versao: 1,
    resposta_oficial: { letra: 'B', confere: true },
    alternativas: [
      { letra: 'A', correta: false, explicacao: 'Errada porque...' },
      { letra: 'B', correta: true, explicacao: 'Certa porque...' },
    ],
    sobre_o_que_voce_escreveu: { acertou: [], ajustar: [], faltou: [] },
    complemento: [],
    parecidas: [],
    fontes: [{ referencia: 'CP, art. 15' }],
  },
  aprendizados_novos: [{ texto: 'Arrependimento eficaz exige ato voluntário.', fonte: 'CP, art. 15' }],
});

describe('validação da saída do Monitor', () => {
  it('aceita um item completo, e o app consegue ler o que foi gravado', () => {
    expect(validarItem(item(), pendente)).toEqual([]);
    expect(lerComentarioMonitor(item().comentario)).not.toBeNull();
  });
  it('recusa comentário sem fonte', () => {
    const i = item();
    i.comentario.fontes = [];
    expect(validarItem(i, pendente).join(' ')).toMatch(/sem fonte/);
  });
  it('recusa aprendizado novo sem fonte', () => {
    const i = item();
    i.aprendizados_novos = [{ texto: 'algo', fonte: '' }];
    expect(validarItem(i, pendente).join(' ')).toMatch(/sem fonte/);
  });
  it('recusa questão que não está entre as pendentes', () => {
    expect(validarItem(item(), undefined).join(' ')).toMatch(/pendentes/);
  });
  it('recusa letra que não existe e alternativas que contradizem a resposta', () => {
    const i = item();
    i.comentario.resposta_oficial.letra = 'D';
    expect(validarItem(i, pendente).join(' ')).toMatch(/não é uma alternativa/);
    const j = item();
    j.comentario.alternativas[0].correta = true;
    expect(validarItem(j, pendente).join(' ')).toMatch(/não batem/);
  });
  it('quando não confere, exige a explicação; "duvida" não exige letra', () => {
    const i = item();
    (i.comentario.resposta_oficial as Record<string, unknown>).confere = false;
    expect(validarItem(i, pendente).join(' ')).toMatch(/observacao/);
    const d = item();
    d.comentario.resposta_oficial = { letra: '', confere: 'duvida' } as never;
    d.comentario.alternativas = [];
    expect(validarItem(d, pendente)).toEqual([]);
  });
  it('compara aprendizados sem acento, caixa e pontuação', () => {
    expect(chaveTexto('O prazo é Decadencial!')).toBe(chaveTexto('o prazo e decadencial'));
  });
});

describe('pergunta da pessoa', () => {
  const comPergunta: Pendente = { ...pendente, pergunta: 'isso é injúria ou calúnia?' };
  const resposta = () => ({
    relacionada: false,
    por_que: 'A questão cobrava desistência voluntária, não crimes contra a honra.',
    resposta: 'Calúnia (art. 138) imputa falsamente fato definido como crime; difamação (art. 139), fato ofensivo à reputação; injúria (art. 140), atributo ofensivo à dignidade ou ao decoro.',
    fontes: [{ referencia: 'CP, arts. 138 a 140' }],
  });
  it('sem pergunta, resposta_pergunta é opcional', () => {
    expect(validarItem(item(), pendente)).toEqual([]);
  });
  it('com pergunta, recusa comentário sem resposta_pergunta', () => {
    expect(validarItem(item(), comPergunta).join(' ')).toMatch(/falta comentario.resposta_pergunta/);
  });
  it('aceita a resposta de pergunta fora do assunto com o porquê e a fonte', () => {
    const i = item() as ReturnType<typeof item> & { comentario: Record<string, unknown> };
    i.comentario.resposta_pergunta = resposta();
    expect(validarItem(i, comPergunta)).toEqual([]);
  });
  it('fora do assunto exige o porquê; a resposta e a fonte são sempre obrigatórias', () => {
    const base = item() as ReturnType<typeof item> & { comentario: Record<string, unknown> };
    base.comentario.resposta_pergunta = { ...resposta(), por_que: '' };
    expect(validarItem(base, comPergunta).join(' ')).toMatch(/por_que/);
    base.comentario.resposta_pergunta = { ...resposta(), resposta: '' };
    expect(validarItem(base, comPergunta).join(' ')).toMatch(/obrigatória/);
    base.comentario.resposta_pergunta = { ...resposta(), fontes: [] };
    expect(validarItem(base, comPergunta).join(' ')).toMatch(/sem fonte/);
    base.comentario.resposta_pergunta = { ...resposta(), relacionada: 'não' };
    expect(validarItem(base, comPergunta).join(' ')).toMatch(/true ou false/);
  });
});

describe('fora do estudo', () => {
  const comPergunta: Pendente = { ...pendente, pergunta: 'qual seu nome?' };
  const fora = (alvo: string, extra: Record<string, unknown> = {}) => ({ alvo, tipo: 'fora_do_estudo', motivo: 'viagem a Búzios', ...extra });
  it('aceita alvo questao sem comentario', () => {
    expect(validarItem({ questao_id: 'q1', user_id: 'u1', fora_do_estudo: fora('questao') }, pendente)).toEqual([]);
  });
  it('recusa alvo questao com comentario junto', () => {
    expect(validarItem({ ...item(), fora_do_estudo: fora('questao') }, pendente).join(' ')).toMatch(/ou é estudo, ou não é/);
  });
  it('recusa tipo inválido e motivo vazio', () => {
    const erros = validarItem({ questao_id: 'q1', user_id: 'u1', fora_do_estudo: fora('questao', { tipo: 'chato', motivo: ' ' }) }, pendente).join(' ');
    expect(erros).toMatch(/tipo/);
    expect(erros).toMatch(/motivo/);
  });
  it('recusa alvo desconhecido', () => {
    expect(validarItem({ questao_id: 'q1', user_id: 'u1', fora_do_estudo: fora('tudo') }, pendente).join(' ')).toMatch(/alvo/);
  });
  it('aceita alvo pergunta sem resposta_pergunta', () => {
    expect(validarItem({ ...item(), fora_do_estudo: fora('pergunta', { tipo: 'sobre_o_monitor' }) }, comPergunta)).toEqual([]);
  });
  it('recusa alvo pergunta com resposta_pergunta junto', () => {
    const i = item() as ReturnType<typeof item> & { comentario: Record<string, unknown> };
    i.comentario.resposta_pergunta = { relacionada: true, resposta: 'Sou o Monitor.', fontes: [{ referencia: 'x' }] };
    expect(validarItem({ ...i, fora_do_estudo: fora('pergunta') }, comPergunta).join(' ')).toMatch(/resposta_pergunta/);
  });
  it('recusa alvo pergunta quando a questão não tem pergunta', () => {
    expect(validarItem({ ...item(), fora_do_estudo: fora('pergunta') }, pendente).join(' ')).toMatch(/não tem pergunta/);
  });
  it('alvo pergunta não dispensa o resto do comentário', () => {
    const i = item();
    i.comentario.fontes = [];
    expect(validarItem({ ...i, fora_do_estudo: fora('pergunta') }, comPergunta).join(' ')).toMatch(/sem fonte/);
  });
  it('texto da marca: a pergunta aparada, ou o enunciado cortado em 500', () => {
    expect(textoDaMarca('pergunta', { ...pendente, pergunta: '  qual seu nome?  ' })).toBe('qual seu nome?');
    expect(textoDaMarca('questao', { ...pendente, enunciado: 'x'.repeat(600) }).length).toBe(500);
  });
});

describe('liberada pelo dono (revisão de negada)', () => {
  const fora = (alvo: string) => ({ alvo, tipo: 'fora_do_estudo', motivo: 'viagem a Búzios' });
  const liberadaQuestao: Pendente = { ...pendente, pergunta: 'qual seu nome?', liberada: 'questao' };
  const soPergunta: Pendente = { ...pendente, pergunta: 'isso é injúria ou calúnia?', liberada: 'pergunta', comentario_existente: item().comentario };
  const resposta = () => ({
    relacionada: false,
    por_que: 'A questão cobrava desistência voluntária, não crimes contra a honra.',
    resposta: 'Calúnia (art. 138) imputa falsamente fato definido como crime; injúria (art. 140) ofende a dignidade ou o decoro.',
    fontes: [{ referencia: 'CP, arts. 138 a 140' }],
  });
  const comResposta = () => {
    const i = item() as ReturnType<typeof item> & { comentario: Record<string, unknown> };
    i.comentario.resposta_pergunta = resposta();
    return i;
  };
  const soResposta = (extra: Record<string, unknown> = {}) => ({ questao_id: 'q1', user_id: 'u1', resposta_pergunta: resposta(), ...extra });

  it('questão liberada com fora_do_estudo alvo questao é recusada', () => {
    expect(validarItem({ questao_id: 'q1', user_id: 'u1', fora_do_estudo: fora('questao') }, liberadaQuestao).join(' ')).toMatch(
      /questão liberada pelo dono: não aceita fora_do_estudo/,
    );
  });
  it('questão liberada com comentário normal passa', () => {
    expect(validarItem(comResposta(), liberadaQuestao)).toEqual([]);
    expect(validarItem(item(), { ...pendente, liberada: 'questao' })).toEqual([]);
  });
  it('questão liberada com pergunta negada (alvo pergunta) passa', () => {
    expect(validarItem({ ...item(), fora_do_estudo: fora('pergunta') }, liberadaQuestao)).toEqual([]);
  });
  it('só a pergunta: resposta válida passa', () => {
    expect(validarItem(soResposta(), soPergunta)).toEqual([]);
  });
  it('só a pergunta: listas de aprendizados vazias contam como ausentes', () => {
    expect(validarItem(soResposta({ aprendizados_novos: [], aprendizados_existentes: [] }), soPergunta)).toEqual([]);
  });
  it('só a pergunta com comentario, com fora_do_estudo ou com aprendizados_novos é recusada', () => {
    const recusa = /modo só a pergunta: mande apenas resposta_pergunta/;
    expect(validarItem(soResposta({ comentario: item().comentario }), soPergunta).join(' ')).toMatch(recusa);
    expect(validarItem(soResposta({ fora_do_estudo: fora('pergunta') }), soPergunta).join(' ')).toMatch(recusa);
    expect(validarItem(soResposta({ aprendizados_novos: item().aprendizados_novos }), soPergunta).join(' ')).toMatch(recusa);
    expect(validarItem(soResposta({ aprendizados_existentes: ['a1'] }), soPergunta).join(' ')).toMatch(recusa);
    // O comentário inteiro (o modo de sempre) no lugar da resposta também é recusado.
    expect(validarItem(comResposta(), soPergunta).join(' ')).toMatch(recusa);
  });
  it('só a pergunta sem fonte na resposta é recusada', () => {
    expect(validarItem(soResposta({ resposta_pergunta: { ...resposta(), fontes: [] } }), soPergunta).join(' ')).toMatch(/sem fonte/);
    expect(validarItem(soResposta({ resposta_pergunta: { ...resposta(), por_que: '' } }), soPergunta).join(' ')).toMatch(/por_que/);
    expect(validarItem({ questao_id: 'q1', user_id: 'u1' }, soPergunta).join(' ')).toMatch(/falta resposta_pergunta/);
  });
  it('item sem liberada valida igual a hoje', () => {
    const semLiberada: Pendente = { ...pendente, liberada: null };
    expect(validarItem(item(), semLiberada)).toEqual([]);
    expect(validarItem({ questao_id: 'q1', user_id: 'u1', fora_do_estudo: fora('questao') }, semLiberada)).toEqual([]);
    expect(validarItem(soResposta(), { ...semLiberada, pergunta: 'isso é injúria?' }).join(' ')).toMatch(/falta comentario/);
  });
});
