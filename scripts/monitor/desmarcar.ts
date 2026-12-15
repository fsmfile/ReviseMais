// Libera o que o Monitor negou (a questão "Negada" ou a pergunta negada), com ou sem pedido de revisão da pessoa.
// Uso: npm run monitor:desmarcar                                   lista as revisões pedidas (mais antigas primeiro) e o uso
//      npm run monitor:desmarcar -- <id da questão>                libera a questão: volta para a fila do Monitor (pendente)
//      npm run monitor:desmarcar -- <id da questão> --pergunta     libera só a pergunta: o Monitor responde só a pergunta
// Chama public.rev_liberar(<id>, <alvo>, 'dono') da migração 0012: numa transação, a revisão vira (ou nasce) liberada, as marcas
// daquele alvo saem de marcas_monitor e, no alvo questao, a questão volta a "pendente". A próxima rodada do Monitor atende
// sem negar de novo (revisoes.ts). Sem a 0012 no banco: "Falta rodar a migração 0012 no banco." e código 1.
import { lit, sql } from './api.ts';
import { faltaA0012, fraseDaLiberacao, SQL_REVISOES_PEDIDAS, type ResultadoLiberar } from './revisoes.ts';

const USO = [
  'Uso: npm run monitor:desmarcar -- <id da questão>              libera a questão negada (volta para a fila do Monitor)',
  '     npm run monitor:desmarcar -- <id da questão> --pergunta   libera só a pergunta negada (o Monitor responde só a pergunta)',
];
const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith('--'));
const alvo = args.includes('--pergunta') ? 'pergunta' : 'questao';

// Sem process.exit() depois de um fetch (derruba o Node 24 no Windows; ver exportar.ts): o código de saída vai em process.exitCode.
try {
  if (!id) {
    const pedidas = await sql<{ protocolo: string; alvo: string; questao_id: string; pessoa: string; pedida_em: string }>(SQL_REVISOES_PEDIDAS);
    if (!pedidas.length) console.log('Nenhuma revisão pedida.');
    else {
      console.log(`${pedidas.length} revisão(ões) pedida(s), mais antigas primeiro:`);
      for (const p of pedidas) {
        const quando = new Date(p.pedida_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        console.log(`  ${p.protocolo} · ${p.alvo} · questão ${p.questao_id} · pessoa ${p.pessoa} · pedida em ${quando}`);
      }
    }
    for (const l of USO) console.log(l);
  } else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    for (const l of USO) console.log(l);
    process.exitCode = 2;
  } else {
    const [linha] = await sql<{ r: string }>(`select public.rev_liberar(${lit(id)}, ${lit(alvo)}, 'dono')::text as r`);
    const r = JSON.parse(linha.r) as ResultadoLiberar;
    console.log(fraseDaLiberacao(r));
    if (!r.ok) process.exitCode = 1;
  }
} catch (e) {
  if (!faltaA0012(e)) throw e;
  console.error('Falta rodar a migração 0012 no banco.');
  process.exitCode = 1;
}
