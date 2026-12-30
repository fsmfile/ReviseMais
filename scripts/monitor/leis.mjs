// Põe em monitor/leis/ o texto oficial das leis do Vade Mecum (public/vade/normas do Tô Advogando), para o Monitor pesquisar no PC em vez
// de abrir o Planalto a cada questão. Testado em 30/12/2026 com 30 questões: acertou todas, mais rápido e gastando menos.
//   node scripts/monitor/leis.mjs      (a rodada chama sozinha; sem lei nova, não faz nada)
// Outra origem: variável MONITOR_LEIS.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAXIMO = 420; // o Grep do Claude Code omite linha com mais de 500 letras

/** A norma em linhas `<artigo> | <texto>`: `^art155 ` acha o artigo inteiro. */
export function textoDaNorma(n) {
  const linhas = [`# ${n.nome} | fonte oficial: ${n.urlOficial} | conferida em ${n.conferidoEm}`];
  for (const b of n.blocos) {
    const pedacos = b.linhas ?? (b.texto ? [{ texto: [b.texto, b.nome].filter(Boolean).join(' - '), notas: b.notas }] : []);
    if (b.rubrica) linhas.push(`${b.id} | (${b.rubrica})`);
    for (const p of pedacos) linhas.push(`${b.id} | ${[p.texto, ...(p.notas ?? [])].join(' ').replace(/\s+/g, ' ')}`);
  }
  return linhas.flatMap(dividir).join('\n');
}

function dividir(linha) {
  const id = linha.startsWith('#') ? '#' : linha.split(' | ')[0];
  const partes = [];
  let resto = linha;
  while (resto.length > MAXIMO) {
    const corte = resto.lastIndexOf(' ', MAXIMO);
    // Sem espaço depois do começo da linha (palavra gigante): fica como está, para não rodar para sempre.
    if (corte <= id.length + 16) break;
    partes.push(resto.slice(0, corte));
    resto = `${id} | (continua) ${resto.slice(corte + 1)}`;
  }
  return [...partes, resto];
}

/** Refaz a pasta só se alguma lei mudou, entrou ou saiu. */
export function atualizarLeis(de, para) {
  const arquivos = existsSync(de) ? readdirSync(de).filter((a) => a.endsWith('.json')).sort() : [];
  if (!arquivos.length) throw new Error(`nenhuma lei em ${de}`);
  const marca = arquivos.map((a) => { const s = statSync(join(de, a)); return `${a} ${s.size} ${Math.round(s.mtimeMs)}`; }).join('\n');
  const arqMarca = join(para, 'origem.marca');
  if (existsSync(arqMarca) && readFileSync(arqMarca, 'utf8') === marca) return { feito: false, normas: arquivos.length };
  const normas = arquivos.map((a) => JSON.parse(readFileSync(join(de, a), 'utf8')));
  mkdirSync(para, { recursive: true });
  rmSync(arqMarca, { force: true }); // parou no meio: a próxima refaz
  for (const n of normas) writeFileSync(join(para, `${n.id}.txt`), textoDaNorma(n));
  writeFileSync(join(para, 'INDICE.txt'), normas.map((n) => `${n.id}.txt | ${n.nome} | ${n.urlOficial}`).join('\n'));
  const valem = new Set([...normas.map((n) => `${n.id}.txt`), 'INDICE.txt']);
  for (const a of readdirSync(para)) if (a.endsWith('.txt') && !valem.has(a)) rmSync(join(para, a));
  writeFileSync(arqMarca, marca);
  return { feito: true, normas: normas.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const r = atualizarLeis(resolve(process.env.MONITOR_LEIS ?? '../../Advogando/AdvogandoGame/public/vade/normas'), resolve('monitor/leis'));
    if (r.feito) console.log(`Leis do PC atualizadas: ${r.normas} normas.`);
  } catch (e) {
    console.error(`AVISO leis: ${e.message}`);
    process.exit(1);
  }
}
