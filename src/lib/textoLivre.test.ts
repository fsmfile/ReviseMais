import { describe, expect, it } from 'vitest';
import { lerColada } from './colarQuestao';
import { aguardaSeparacao } from './questoes';
import { porAlternativa, separarTexto, textoDaQuestao, tirarRespostas } from './textoLivre';

const Q = 'Qual o prazo do mandado de segurança?';
const quatro = `${Q}\na) 30 dias\nb) 60 dias\nc) 120 dias\nd) 180 dias`;

describe('separar o texto escrito num campo só', () => {
  it('separa com segurança e lê as respostas da última linha', () => {
    const t = separarTexto(`${quatro}\nmarquei a, certa c`);
    expect(t).toMatchObject({ segura: true, formato: 'multipla', enunciado: Q, marcada: 'A', gabarito: 'C' });
    expect(t.alternativas).toHaveLength(4);
    expect(t.alternativas[3]).toEqual({ letra: 'D', texto: '180 dias' });
  });
  it('cinco alternativas, e "A:" também marca alternativa', () => {
    expect(separarTexto(`${quatro}\ne) 240 dias`).alternativas.map((a) => a.letra).join('')).toBe('ABCDE');
    expect(separarTexto(`${Q}\nA: 30 dias\nB: 60 dias\nC: 120 dias\nD: 180 dias`)).toMatchObject({ segura: true, enunciado: Q });
  });
  it.each([
    ['C virou ≈', `${Q}\nA. 30 dias\nB. 60 dias\n≈. 120 dias\nD. 180 dias`],
    ['E virou £', `${quatro}\n£. 240 dias`],
    ['sem letras', `${Q}\n\n30 dias\n60 dias\n120 dias\n180 dias`],
    ['três alternativas', `${Q}\na) 30 dias\nb) 60 dias\nc) 120 dias`],
    ['alternativa vazia', `${Q}\na) 30 dias\nb)\nc) 120 dias\nd) 180 dias`],
    ['sem enunciado', 'a) 30 dias\nb) 60 dias\nc) 120 dias\nd) 180 dias'],
  ])('na dúvida não separa: %s', (_n, texto) => {
    expect(separarTexto(texto)).toMatchObject({ segura: false, formato: 'multipla', enunciado: texto, alternativas: [] });
  });
  it('sem separar, ainda lê a linha de respostas, e o enunciado guarda o texto inteiro', () => {
    const texto = `${Q}\n30 dias\n60 dias\nmarquei a, certa b`;
    expect(separarTexto(texto)).toMatchObject({ segura: false, enunciado: texto, marcada: 'A', gabarito: 'B' });
  });
  it('I, II e III e "assinale a alternativa correta" ficam no enunciado', () => {
    const enun = 'Sobre prazos:\nI. São dias úteis.\nII. São dias corridos.\nAssinale a alternativa correta';
    expect(separarTexto(`${enun}\na) Só I\nb) Só II\nc) I e II\nd) Nenhuma`)).toMatchObject({ segura: true, enunciado: enun, gabarito: '' });
  });
  describe.each(['Assinale a alternativa correta.', 'Assinale a alternativa correta:', 'Marque a resposta correta.'])('"%s" com a letra A na linha de baixo', (fim) => {
    it.each(['A) ', 'A. ', 'A\n'])('marca %j: não vira resposta certa', (marca) => {
      const alts = ['Um.', 'Dois.', 'Três.', 'Quatro.'].map((x, i) => marca.replace('A', 'ABCD'[i]) + x).join('\n');
      expect(separarTexto(`${Q}\n${fim}\n${alts}`)).toMatchObject({ segura: true, enunciado: `${Q}\n${fim}`, gabarito: '' });
    });
  });
  it('certo ou errado escrito no texto', () => {
    expect(separarTexto('O habeas corpus é gratuito.\nmarquei errado, gabarito certo')).toMatchObject({
      segura: true,
      formato: 'certo_errado',
      enunciado: 'O habeas corpus é gratuito.',
      alternativas: [{ letra: 'C', texto: 'Certo' }, { letra: 'E', texto: 'Errado' }],
      marcada: 'E',
      gabarito: 'C',
    });
  });
  it('Cebraspe sem alternativas é certo ou errado; com linhas que parecem alternativas, não', () => {
    expect(separarTexto('Banca: Cebraspe\nJulgue o item.\nO habeas corpus é gratuito.')).toMatchObject({ segura: true, formato: 'certo_errado' });
    const mal = `Banca: Cebraspe\n${Q}\n4) 30 dias\n8) 60 dias\n≈) 120 dias\nD) 180 dias`;
    expect(separarTexto(mal)).toMatchObject({ segura: false, formato: 'multipla', enunciado: mal, alternativas: [] });
  });
  it('"marquei errado" numa questão com alternativas: não adivinha a letra E, deixa para o Monitor', () => {
    const texto = `${quatro}\nmarquei errado`;
    expect(separarTexto(texto)).toMatchObject({ segura: false, enunciado: texto, marcada: '', gabarito: '' });
  });
  it('lê banca, prova e matéria do cabeçalho', () => {
    expect(separarTexto(`Ano: 2024 Banca: FGV Órgão: OAB Prova: FGV - 2024 - OAB - Exame XLI - Primeira Fase\nDireito Constitucional\n${quatro}`)).toMatchObject({
      segura: true,
      banca: 'FGV',
      materia: 'Direito Constitucional',
      enunciado: Q,
    });
  });
  it('texto vazio não é separação', () => {
    expect(separarTexto('  \n ')).toMatchObject({ segura: false, enunciado: '', alternativas: [] });
  });
});

describe('linha de respostas', () => {
  it.each([
    ['Marquei a letra C e a certa era a D', 'C', 'D'],
    ['Gabarito: B', '', 'B'],
    ['eu marquei a, mas a certa é b.', 'A', 'B'],
    ['a resposta correta é a letra c', '', 'C'],
    ['gabarito c marquei a', 'A', 'C'],
  ])('%s', (l, marcada, gabarito) => {
    expect(tirarRespostas(`x\n${l}`)).toEqual({ texto: 'x', marcada, gabarito, certoErrado: false });
  });
  it('em duas linhas, no fim', () => {
    expect(tirarRespostas('x\nmarquei a\ncerta b\n')).toMatchObject({ texto: 'x', marcada: 'A', gabarito: 'B' });
  });
  it.each(['assinale a alternativa correta', 'certa vez, o autor', 'marquei a alternativa errada', 'resposta é nula', 'correta a proposta do autor'])(
    'não é linha de respostas: %s',
    (l) => expect(tirarRespostas(`x\n${l}`)).toMatchObject({ texto: `x\n${l}`, marcada: '', gabarito: '' }),
  );
});

describe('+ Alternativa', () => {
  it('põe a próxima letra onde está o cursor, até e)', () => {
    expect(porAlternativa(Q, Q.length)).toEqual({ texto: `${Q}\na) `, cursor: Q.length + 4 });
    expect(porAlternativa(quatro, quatro.length)!.texto).toBe(`${quatro}\ne) `);
    expect(porAlternativa(`${quatro}\ne) x`, quatro.length + 5)).toBeNull();
  });
  it('no campo vazio ou numa linha vazia, não pula linha', () => {
    expect(porAlternativa('', 0)).toEqual({ texto: 'a) ', cursor: 3 });
    expect(porAlternativa(`${Q}\n`, Q.length + 1)).toEqual({ texto: `${Q}\na) `, cursor: Q.length + 4 });
  });
  it('com o cursor no meio, o que vem depois desce uma linha', () => {
    expect(porAlternativa(`${Q}\nfim`, Q.length)).toEqual({ texto: `${Q}\na) \nfim`, cursor: Q.length + 4 });
  });
});

describe('questão gravada', () => {
  it('questão antiga vira texto e volta igual', () => {
    const l = separarTexto(quatro);
    const texto = textoDaQuestao({ formato: 'multipla', enunciado: l.enunciado, alternativas: l.alternativas });
    expect(separarTexto(texto)).toMatchObject({ segura: true, alternativas: l.alternativas });
  });
  it('com texto_livre, é ele; certo ou errado antigo é só o enunciado', () => {
    expect(textoDaQuestao({ formato: 'multipla', enunciado: 'x', alternativas: [], texto_livre: 'como escrevi' })).toBe('como escrevi');
    expect(textoDaQuestao({ formato: 'certo_errado', enunciado: 'x', alternativas: [{ letra: 'C', texto: 'Certo' }] })).toBe('x');
  });
  it('aguarda separação só com texto livre e sem alternativas', () => {
    expect(aguardaSeparacao({ texto_livre: 'x', alternativas: [] })).toBe(true);
    expect(aguardaSeparacao({ texto_livre: 'x', alternativas: [{ letra: 'A', texto: 'x' }] })).toBe(false);
    expect(aguardaSeparacao({ texto_livre: null, alternativas: [] })).toBe(false);
    expect(aguardaSeparacao({ alternativas: [] })).toBe(false);
  });
});

it('lerColada devolve cada alternativa como veio, com as quebras de linha', () => {
  expect(lerColada(`${Q}\na) 30\ndias\nb) 60`).trechos).toEqual(['30\ndias\n', '60']);
});
