import { describe, expect, it } from 'vitest';
import { aguardaSeparacao, CERTO_ERRADO, type Questao } from './questoes';
import { herdarDaUltima, interpretar, lerRascunhoGuardado, montarQuestao, rascunhoDe, rascunhoVazio, SEM_RESPOSTA, trocarTexto, valeGuardar, validarRascunho, type Rascunho } from './rascunhoQuestao';
import type { Disciplina, Plano } from './types';

const Q = 'Qual o prazo do mandado de segurança?';
const SEGURO = `${Q}\na) 30 dias\nb) 60 dias\nc) 120 dias\nd) 180 dias`;
const SOLTO = `${Q}\n30 dias\n60 dias\n120 dias`;
const base = (texto = SEGURO) => ({ ...rascunhoVazio(), materia: 'Direito Constitucional', texto });
const gravada = (r = base(), extra: Partial<Questao> = {}) =>
  ({ ...montarQuestao(r)!, id: 'x', status: 'pendente', comentario_monitor: null, comentada_em: null, lida_em: null, criada_em: '2026-12-29T10:00:00Z', atualizada_em: '', ...extra }) as Questao;

describe('montar a questão', () => {
  it('texto seguro: separa e guarda o texto como foi escrito', () => {
    const texto = `${SEGURO}\nmarquei a, certa c\n`;
    const q = montarQuestao(base(texto))!;
    expect(q).toMatchObject({ enunciado: Q, formato: 'multipla', marcada: 'A', gabarito: 'C', texto_livre: texto });
    expect(q.alternativas.map((a) => a.texto)).toEqual(['30 dias', '60 dias', '120 dias', '180 dias']);
    expect(aguardaSeparacao(q)).toBe(false);
  });
  it('texto não seguro: grava inteiro e fica esperando o Monitor separar', () => {
    const q = montarQuestao(base(SOLTO))!;
    expect(q).toMatchObject({ enunciado: SOLTO, alternativas: [], formato: 'multipla', texto_livre: SOLTO, marcada: null, gabarito: '' });
    expect(aguardaSeparacao(q)).toBe(true);
  });
  it('a pessoa disse que a separação está errada: fica para o Monitor', () => {
    expect(montarQuestao({ ...base(), deixarParaOMonitor: true })).toMatchObject({ enunciado: SEGURO, alternativas: [] });
  });
  it('as chaves são as 14 que o banco deixa a pessoa gravar', () => {
    expect(Object.keys(montarQuestao(base())!).sort()).toEqual(
      ['plano_id', 'disciplina_id', 'assunto_id', 'materia', 'banca', 'prova', 'formato', 'enunciado', 'alternativas', 'marcada', 'gabarito', 'comentario', 'pergunta', 'texto_livre'].sort(),
    );
  });
  it('apara os campos escritos e deixa nulo o que ficou vazio', () => {
    expect(montarQuestao({ ...base(), banca: '  ', prova: ' OAB ', comentario: ' estudei ', pergunta: '  por quê?  ' })).toMatchObject({
      banca: null, prova: 'OAB', comentario: 'estudei', pergunta: 'por quê?', plano_id: null, assunto_id: null,
    });
  });
  it('o toque vale mais que o texto', () => {
    expect(montarQuestao({ ...base(`${SEGURO}\nmarquei a, certa b`), gabarito: 'C' })).toMatchObject({ marcada: 'A', gabarito: 'C' });
  });
});

describe('formato', () => {
  it('certo ou errado tocado: o texto é o enunciado, sem a linha de respostas', () => {
    expect(interpretar({ ...base('O ato é nulo.\nmarquei errado'), formato: 'certo_errado' })).toMatchObject({
      separada: true, formato: 'certo_errado', enunciado: 'O ato é nulo.', alternativas: CERTO_ERRADO, marcada: 'E',
    });
  });
  it('certo ou errado tocado num texto em que o app ficou na dúvida: lê "marquei errado" assim mesmo', () => {
    expect(interpretar({ ...base('João foi preso.\nPedro o soltou.\nO ato é nulo.\nmarquei errado, gabarito certo'), formato: 'certo_errado' })).toMatchObject({ separada: true, marcada: 'E', gabarito: 'C' });
  });
  it('múltipla tocada num texto que parecia certo ou errado: fica para o Monitor', () => {
    expect(interpretar({ ...base('Banca: Cebraspe\nJulgue o item.'), formato: 'multipla' })).toMatchObject({ separada: false, formato: 'multipla', alternativas: [] });
  });
  it('trocar o formato não leva a letra do outro: "Gabarito: Certo" não vira C de múltipla, "gabarito: B" não vira nada em certo ou errado', () => {
    expect(interpretar({ ...base('Julgue o item.\nGabarito: Certo'), formato: 'multipla' })).toMatchObject({ separada: false, gabarito: '' });
    expect(interpretar({ ...base('O ato é nulo.\ngabarito: b'), formato: 'certo_errado' })).toMatchObject({ gabarito: '' });
    expect(interpretar({ ...base('O ato é nulo.\ngabarito: c'), formato: 'certo_errado' })).toMatchObject({ gabarito: 'C' });
  });
});

describe('"Não lembro" e "Não sei" tocados', () => {
  it('valem mais que o texto, e continuam valendo ao editar', () => {
    const r = { ...base(`${SEGURO}\nmarquei a, certa b`), marcada: SEM_RESPOSTA, gabarito: SEM_RESPOSTA };
    expect(validarRascunho(r)).toEqual([]);
    expect(montarQuestao(r)).toMatchObject({ marcada: null, gabarito: '' });
    expect(montarQuestao(rascunhoDe(gravada(r)))).toMatchObject({ marcada: null, gabarito: '' });
  });
});

describe('chegou outra questão pelo Compartilhar', () => {
  it('trocar pelo texto novo não leva nada da questão anterior', () => {
    const anterior: Rascunho = { ...base(), banca: 'FGV', mexeuNosDados: true, marcada: 'A', gabarito: 'B', formato: 'multipla', comentario: 'da outra', pergunta: 'da outra', deixarParaOMonitor: true };
    expect(trocarTexto(anterior, 'nova')).toEqual({ ...rascunhoVazio(), texto: 'nova' });
  });
  it('com o campo ainda vazio, fica o que ela já preencheu', () => {
    const r = { ...base(' \n'), mexeuNosDados: true, comentario: 'x' };
    expect(trocarTexto(r, 'nova')).toEqual({ ...r, texto: 'nova' });
  });
});

describe('guardar no aparelho', () => {
  it('questão nova: só depois que a pessoa escreveu ou mexeu em algo; os dados repetidos sozinhos não contam', () => {
    expect(valeGuardar(rascunhoVazio(), null)).toBe(false);
    expect(valeGuardar({ ...rascunhoVazio(), materia: 'Direito Civil', banca: 'FGV' }, null)).toBe(false);
    expect(valeGuardar({ ...rascunhoVazio(), texto: ' \n' }, null)).toBe(false);
    for (const p of [{ texto: 'x' }, { comentario: 'x' }, { pergunta: 'x' }, { mexeuNosDados: true }]) expect(valeGuardar({ ...rascunhoVazio(), ...p }, null)).toBe(true);
  });
  it('edição: só se ficou diferente do que está gravado', () => {
    expect(valeGuardar(base(), base())).toBe(false);
    expect(valeGuardar({ ...base(), texto: '' }, base())).toBe(true);
  });
});

describe('validar', () => {
  it('só matéria e texto são obrigatórios', () => {
    expect(validarRascunho(rascunhoVazio())).toEqual(['Diga de que matéria é a questão.', 'Escreva ou cole a questão.']);
    expect(montarQuestao(rascunhoVazio())).toBeNull();
    expect(validarRascunho(base())).toEqual([]);
    expect(validarRascunho(base(SOLTO))).toEqual([]);
  });
  it('separada: a certa e a marcada precisam existir', () => {
    expect(validarRascunho({ ...base(), gabarito: 'E' })).toEqual(['A resposta certa precisa ser uma das alternativas.']);
    expect(validarRascunho({ ...base(), marcada: 'E' })).toEqual(['A alternativa que você marcou precisa existir.']);
  });
  it('não separada: qualquer letra vale, porque o app não sabe quais existem', () => {
    expect(validarRascunho({ ...base(SOLTO), gabarito: 'E', marcada: 'D' })).toEqual([]);
  });
});

describe('abrir rascunho e questão de antes', () => {
  it('rascunho antigo do aparelho vira texto, sem perder nada', () => {
    const r = lerRascunhoGuardado({ enunciado: 'E?', alternativas: ['x', 'y', '', '', ''], formato: 'multipla', materia: 'M', banca: 'FGV', gabarito: 'B', comentario: 'c' })!;
    expect(r).toMatchObject({ texto: 'E?\n\na) x\nb) y', materia: 'M', banca: 'FGV', gabarito: 'B', comentario: 'c', formato: '', mexeuNosDados: true });
    expect(r).not.toHaveProperty('enunciado');
    expect(r).not.toHaveProperty('alternativas');
  });
  it('rascunho antigo de certo ou errado mantém o formato; o vazio continua vazio', () => {
    expect(lerRascunhoGuardado({ enunciado: 'O ato é nulo.', alternativas: ['', '', '', '', ''], formato: 'certo_errado', gabarito: 'E' })).toMatchObject({ texto: 'O ato é nulo.', formato: 'certo_errado', gabarito: 'E' });
    expect(lerRascunhoGuardado({ enunciado: '', alternativas: ['', '', '', '', ''], formato: 'multipla', materia: '' })).toEqual(rascunhoVazio());
  });
  it('rascunho novo volta igual; lixo vira null', () => {
    const r = { ...base(), marcada: 'A', deixarParaOMonitor: true };
    expect(lerRascunhoGuardado(JSON.parse(JSON.stringify(r)))).toEqual(r);
    for (const lixo of [null, 3, 'x', []]) expect(lerRascunhoGuardado(lixo)).toBeNull();
    expect(lerRascunhoGuardado({ texto: 7, materia: null })).toEqual(rascunhoVazio());
  });
  it('editar: o texto como foi escrito, ou montado nas questões de antes', () => {
    const texto = `${SEGURO}\ncerta c`;
    expect(rascunhoDe(gravada(base(texto)))).toMatchObject({ texto, gabarito: '', mexeuNosDados: true, deixarParaOMonitor: false });
    expect(montarQuestao(rascunhoDe(gravada(base(texto))))).toMatchObject({ gabarito: 'C' });
    const antiga = gravada(base(), { texto_livre: null, gabarito: 'B' });
    expect(rascunhoDe(antiga).texto).toBe(`${Q}\n\na) 30 dias\nb) 60 dias\nc) 120 dias\nd) 180 dias`);
    expect(montarQuestao(rascunhoDe(antiga))).toMatchObject({ enunciado: Q, gabarito: 'B', alternativas: antiga.alternativas });
    expect(rascunhoDe({ ...antiga, pergunta: undefined }).pergunta).toBe('');
  });
  it('editar a linha de respostas muda as respostas; o que ela tocou continua valendo', () => {
    const editar = (r: Rascunho, texto: string) => montarQuestao({ ...rascunhoDe(gravada(r)), texto });
    expect(editar(base(`${SEGURO}\nmarquei a, certa b`), `${SEGURO}\nmarquei d, certa c`)).toMatchObject({ marcada: 'D', gabarito: 'C' });
    expect(editar({ ...base(`${SEGURO}\nmarquei a, certa b`), marcada: 'C' }, `${SEGURO}\nmarquei d, certa c`)).toMatchObject({ marcada: 'C', gabarito: 'C' });
  });
  it('certo ou errado que o app leu no texto não fica preso ao editar; o que ela tocou fica', () => {
    const lido = base('O ato é nulo.\nmarquei errado');
    expect(montarQuestao({ ...rascunhoDe(gravada(lido)), texto: SEGURO })).toMatchObject({ formato: 'multipla', marcada: null });
    expect(montarQuestao(rascunhoDe(gravada(lido)))).toMatchObject({ formato: 'certo_errado', marcada: 'E' });
    expect(rascunhoDe(gravada({ ...base('O ato é nulo.'), formato: 'certo_errado' })).formato).toBe('certo_errado');
  });
  it('editar a que ela deixou para o Monitor continua assim', () => {
    expect(rascunhoDe(gravada({ ...base(), deixarParaOMonitor: true })).deixarParaOMonitor).toBe(true);
    expect(rascunhoDe(gravada(base(SOLTO))).deixarParaOMonitor).toBe(false);
  });
});

describe('repetir os dados da última questão', () => {
  const plano = (p: Partial<Plano> = {}) => ({ id: 'p1', nome: 'P', ordem: 0, ...p }) as Plano;
  const disciplina = { id: 'd1', plano_id: 'p1', nome: 'Direito Civil', ordem: 0 } as Disciplina;
  const nova = gravada(base(), { plano_id: 'p1', disciplina_id: 'd1', assunto_id: 'a1', materia: 'Direito Civil', banca: 'FGV', prova: 'OAB 41', criada_em: '2026-12-29T12:00:00Z' });
  const velha = gravada(base(), { materia: 'Direito Penal', banca: 'FCC', criada_em: '2026-12-01T12:00:00Z' });
  it('copia plano, matéria, banca e prova da mais nova, nunca o assunto', () => {
    expect(herdarDaUltima(rascunhoVazio(), [velha, nova], [plano()], [disciplina])).toMatchObject({
      planoId: 'p1', disciplinaId: 'd1', assuntoId: '', materia: 'Direito Civil', banca: 'FGV', prova: 'OAB 41', mexeuNosDados: false,
    });
  });
  it('plano encerrado, plano apagado ou disciplina apagada: só a matéria escrita', () => {
    const semPlano = { planoId: '', disciplinaId: '', materia: 'Direito Civil', banca: 'FGV' };
    expect(herdarDaUltima(rascunhoVazio(), [nova], [plano({ encerrado_em: '2026-12-20' })], [disciplina])).toMatchObject(semPlano);
    expect(herdarDaUltima(rascunhoVazio(), [nova], [], [disciplina])).toMatchObject(semPlano);
    expect(herdarDaUltima(rascunhoVazio(), [nova], [plano()], [])).toMatchObject(semPlano);
  });
  it('não mexe se a pessoa já mexeu ou se não há questão', () => {
    const r = { ...rascunhoVazio(), mexeuNosDados: true };
    expect(herdarDaUltima(r, [nova], [plano()], [disciplina])).toBe(r);
    const v = rascunhoVazio();
    expect(herdarDaUltima(v, [], [plano()], [disciplina])).toBe(v);
  });
  const CAB = 'Ano: 2024 Banca: FGV Órgão: OAB Prova: FGV - 2024 - OAB - Exame XLI - Primeira Fase\nDireito Constitucional\n';
  it('o cabeçalho do texto vale mais que o repetido; o que a pessoa mexeu vale mais que tudo', () => {
    const r = { ...base(CAB + SEGURO), banca: 'FCC', prova: 'X' };
    expect(interpretar(r)).toMatchObject({ banca: 'FGV', prova: 'FGV - 2024 - OAB - Exame XLI - Primeira Fase' });
    expect(interpretar({ ...r, banca: '', mexeuNosDados: true })).toMatchObject({ banca: '', prova: 'X' });
  });
  it('banca ou prova diferente no texto: a outra não é repetida, porque é de outra prova', () => {
    const r = { ...base(`Banca: FGV\n${SEGURO}`), banca: 'FCC', prova: 'TJSP 2024' };
    expect(interpretar(r)).toMatchObject({ banca: 'FGV', prova: '' });
    expect(interpretar({ ...r, banca: 'fgv' })).toMatchObject({ banca: 'FGV', prova: 'TJSP 2024' });
    expect(interpretar({ ...r, texto: `Prova: OAB 41\n${SEGURO}` })).toMatchObject({ banca: '', prova: 'OAB 41' });
  });
  it('matéria diferente no texto solta o plano repetido; a mesma matéria mantém', () => {
    const r = { ...base(CAB + SEGURO), planoId: 'p1', disciplinaId: 'd1', materia: 'Direito Civil' };
    expect(interpretar(r)).toMatchObject({ materia: 'Direito Constitucional', planoId: '', disciplinaId: '', assuntoId: '' });
    expect(interpretar({ ...r, materia: 'DIREITO CONSTITUCIONAL' })).toMatchObject({ materia: 'DIREITO CONSTITUCIONAL', planoId: 'p1', disciplinaId: 'd1' });
  });
});
