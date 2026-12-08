// Desfaz marca injusta (o Monitor achou que não era estudo, mas era).
// Uso: npm run monitor:desmarcar -- <id da questão>
// Apaga as marcas da questão em marcas_monitor e, se ela ficou "não comentada", devolve para "pendente":
// a próxima rodada do Monitor comenta. Pergunta marcada por engano: a marca some, mas a questão continua
// comentada sem resposta à pergunta (a pessoa pode cadastrar a dúvida de novo).
import { lit, sql } from './api.ts';
import { sqlDesmarcar } from './marcas.ts';

const id = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
  console.log('Uso: npm run monitor:desmarcar -- <id da questão>');
  process.exit(2);
}
const antes = await sql<{ n: number }>(`select count(*)::int as n from public.marcas_monitor where questao_id = ${lit(id)}`);
const voltou = await sql<{ id: string }>(sqlDesmarcar(id));
const depois = await sql<{ n: number }>(`select count(*)::int as n from public.marcas_monitor where questao_id = ${lit(id)}`);
console.log(`${antes[0].n - depois[0].n} marca(s) apagada(s). ${voltou.length ? 'A questão voltou para a fila do Monitor (pendente).' : 'A questão não estava "não comentada": o estado dela não mudou.'}`);
