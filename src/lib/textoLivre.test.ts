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
  it.each([
    ['a "E" perdeu o ponto', 'E 240 dias'],
    ['a "E" virou "EJ"', 'EJ 240 dias'],
    ['a "E" virou "e}"', 'e} 240 dias'],
    ['a "E" virou "£)"', '£)240 dias'],
    ['a "E" sumiu', '240 dias'],
    ['respostas de um jeito que o app não lê', 'marquei a, era c'],
    ['um recado', 'Errei porque confundi com o habeas data, que não tem prazo.'],
  ])('linha a mais depois da última alternativa, não separa: %s', (_n, linha) => {
    const texto = `${quatro}\n${linha}`;
    expect(separarTexto(texto)).toMatchObject({ segura: false, enunciado: texto, alternativas: [], marcada: '', gabarito: '' });
  });
  describe('alternativas compridas, quebradas no meio pela tela de onde vieram', () => {
    const longa = (l: string) => `${l}) o prazo de cento e vinte dias corre da ciência\ndo ato impugnado pelo interessado.`;
    const longas = `${Q}\n${['a', 'b', 'c', 'd'].map(longa).join('\n')}`;
    it('separa quando a última também só continua na linha de baixo', () => {
      expect(separarTexto(longas).alternativas[3]).toEqual({ letra: 'D', texto: 'o prazo de cento e vinte dias corre da ciência do ato impugnado pelo interessado.' });
    });
    it.each(['E o prazo não existe', '\nErrei porque confundi com o habeas data, que não tem prazo.', 'curta\nErrei essa'])('não separa se sobrou outra coisa: %j', (linha) => {
      expect(separarTexto(`${longas}\n${linha}`).segura).toBe(false);
    });
  });
  it('duas questões coladas juntas: não separa', () => {
    expect(separarTexto(`${quatro}\n\nQual o prazo da apelação?\na) 5 dias\nb) 10 dias\nc) 15 dias\nd) 30 dias`)).toMatchObject({ segura: false, alternativas: [] });
  });
  it('"Minha resposta: A" é o que ela marcou, não a certa', () => {
    expect(separarTexto(`${quatro}\nMinha resposta: A`)).toMatchObject({ segura: true, marcada: 'A', gabarito: '' });
    expect(separarTexto(`Sua resposta: A\n${quatro}`).gabarito).toBe('');
  });
  it.each(['marquei errado', 'respondi certo'])('"%s" depois de opções sem letra: não vira certo ou errado', (fim) => {
    const texto = `${Q}\n30 dias\n60 dias\n120 dias\n180 dias\n${fim}`;
    expect(separarTexto(texto)).toMatchObject({ segura: false, formato: 'multipla', enunciado: texto, marcada: '', gabarito: '' });
    expect(separarTexto(`Assinale a opção correta.\nO habeas data é pago.\nO habeas corpus é gratuito.\n${fim}`).segura).toBe(false);
    expect(separarTexto(`${Q}\n${fim}`).segura).toBe(false);
  });
  it('opções sem letra numa questão da Cebraspe: não vira certo ou errado', () => {
    expect(separarTexto(`Banca: Cebraspe\n${Q}\n30 dias\n60 dias\n120 dias\n180 dias`)).toMatchObject({ segura: false, formato: 'multipla' });
  });
  it('certo ou errado de verdade continua: um item, com texto antes, ou com as duas opções do site', () => {
    expect(separarTexto('O habeas corpus é gratuito.\nmarquei errado')).toMatchObject({ segura: true, formato: 'certo_errado', marcada: 'E' });
    expect(separarTexto('João foi preso.\nPedro o soltou.\nJulgue o item a seguir.\nO habeas corpus é gratuito.\nrespondi certo')).toMatchObject({ segura: true, formato: 'certo_errado', marcada: 'C' });
    expect(separarTexto('João foi preso.\nPedro o soltou.\nO habeas corpus é gratuito.\nCerto\nErrado')).toMatchObject({ segura: true, formato: 'certo_errado' });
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
    ['marquei A e o gabarito é C', 'A', 'C'],
    ['marquei a e a certa é b', 'A', 'B'],
    ['marquei a e certa b', 'A', 'B'],
    ['a certa é a e eu marquei b', 'B', 'A'],
    ['gabarito a e marquei c', 'C', 'A'],
    ['marquei a mas a certa era e', 'A', 'E'],
    ['marquei a letra a e a certa é a letra b', 'A', 'B'],
    ['marquei a a e a certa a b', 'A', 'B'],
    ['marquei a e', 'E', ''],
    ['marquei a e, a certa é a a', 'E', 'A'],
    ['marquei e e a certa é a', 'E', 'A'],
    ['marquei b certa c', 'B', 'C'],
    ['minha resposta foi a e a correta é d', 'A', 'D'],
  ])('%s', (l, marcada, gabarito) => {
    expect(tirarRespostas(`x\n${l}`)).toEqual({ texto: 'x', marcada, gabarito, certoErrado: false });
  });
  it('todas as letras, em muitas frases: acerta ou deixa para o Monitor, nunca lê a letra errada', () => {
    const marquei = ['marquei X', 'marquei a X', 'eu marquei a letra X', 'Marquei: X', 'respondi X', 'marquei (X)', 'minha resposta foi X', 'marquei a alternativa X'];
    const certa = ['certa Y', 'a certa é Y', 'a certa é a Y', 'a certa era a letra Y', 'gabarito Y', 'gabarito: Y', 'o gabarito é Y', 'a resposta correta é a Y', 'a correta era Y', 'a certa: Y'];
    const juntas = [', ', ' e ', ', mas ', ' mas ', '. ', ' ', ' - ', '\n'];
    const erradas: string[] = [];
    let lidas = 0;
    let total = 0;
    for (const x of 'ABCDE')
      for (const y of 'ABCDE')
        for (const m of marquei)
          for (const c of certa)
            for (const j of juntas)
              for (const frase of [m + j + c, c + j + m]) {
                for (const f of [frase.replace('X', x).replace('Y', y), frase.replace('X', x.toLowerCase()).replace('Y', y.toLowerCase())]) {
                  // "a certa é a e marquei a": qualquer pessoa lê "A, e marquei". Sem vírgula nem maiúscula, não há como saber que era a E.
                  if (/ a e (?:eu |a |o )?(?:[Mm]arquei|respondi|minha|certa|gabarito|correta|resposta)/.test(f) && [x, y].includes('E')) continue;
                  const r = tirarRespostas(`x\n${f}`);
                  total++;
                  if (r.marcada === x && r.gabarito === y) lidas++;
                  else if ((r.marcada && r.marcada !== x) || (r.gabarito && r.gabarito !== y)) erradas.push(`${f} => ${r.marcada}/${r.gabarito}`);
                }
              }
    expect(erradas.slice(0, 20)).toEqual([]);
    expect(lidas / total).toBeGreaterThan(0.95);
  });
  it('em duas linhas, no fim', () => {
    expect(tirarRespostas('x\nmarquei a\ncerta b\n')).toMatchObject({ texto: 'x', marcada: 'A', gabarito: 'B' });
  });
  it.each(['marquei a certa: b', 'marquei a alternativa correta: b', 'marquei a e b', 'marquei d mas é b', 'assinale a alternativa correta', 'certa vez, o autor', 'marquei a alternativa errada', 'resposta é nula', 'correta a proposta do autor'])(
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
