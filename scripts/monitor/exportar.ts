// Exporta as questões pendentes de todas as pessoas, com o que cada uma já tem no caderno, para os agentes do Monitor.
// Uso: npm run monitor:exportar [-- --por-lote 6]
//      rodada automática (agendado.ps1): -- --automatico
//        --ociosos N    só pessoas cuja questão pendente mais recente (cadastrada ou editada) está parada há N minutos
//                       (no --automatico, sem este argumento, vale a regra monitor.ocioso_min, hoje 20)
//        --automatico   conta as tentativas em monitor/automatico.json: questão tentada há pouco (regra monitor.espera_falha_min,
//                       hoje 1 hora) espera, e depois de monitor.tentativas_max (hoje 3) sai da fila automática (fica para o dono)
// As regras monitor.* vêm do banco (tela Regras da administração) a cada rodada; o último valor lido fica em monitor/regras.json
// e, sem banco nem arquivo, vale o padrão do código. --por-lote e --ociosos na linha de comando vencem a regra.
// Liberadas pelo dono (revisão de negada, migração 0012; revisoes.ts): a questão liberada vai com `liberada: 'questao'` (o agente
// não decide de novo se é estudo) e a pergunta liberada de uma questão já comentada vai como item `liberada: 'pergunta'`, com o
// comentário gravado em `comentario_existente` (modo só a pergunta). As duas passam pela mesma espera, tentativas e lotes.
// Sem a 0012 no banco: linha `AVISO revisões: …` e a rodada segue como antes.
// Com a cobrança ligada, cada pessoa tem uma cota de questões comentadas por mês (cota.ts): as que passam dela, na ordem de cadastro,
// esperam o mês seguinte. Desligada, ninguém tem limite. Sem a função no banco: linha `AVISO cota: …`, também sem limite.
// Só LEITURA no banco. Grava em monitor/ (pasta no .gitignore: são dados pessoais, nunca vão para o git).
//   monitor/pendentes/AAAA-MM-DD-HHmm.json        tudo, para conferência
//   monitor/lotes/AAAA-MM-DD-HHmm-lote-N.json     o que cada agente recebe (uma pessoa por lote; pessoa grande divide)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from './api.ts';
import { dentroDaCota, lerCotas } from './cota.ts';
import { carimbo, opcoesDaRodada, pessoasOciosas, registrarTentativas, semAsEditadas, separarPorTentativa, type Tentativas } from './fila.ts';
import { ARQ_REGRAS, lerRegrasDoMonitor } from './regras.ts';
import { COLUNAS_DO_LOTE, esperandoOMonitor, lerLiberadas, type QuestaoDoLote } from './revisoes.ts';

// As regras vêm do banco a cada rodada; se ele falhar, o último valor lido ou o padrão do código (nunca lança).
const { regras, origem, problemas } = await lerRegrasDoMonitor();
if (origem !== 'banco') console.log(`AVISO regras: usando ${origem === 'arquivo' ? `o último valor lido (${ARQ_REGRAS})` : 'o padrão do código'}`);
for (const p of problemas) console.log(`AVISO regras: ${p}`);
const { porLote: PORLOTE, ociosos: OCIOSOS, automatico: AUTOMATICO } = opcoesDaRodada(process.argv.slice(2), regras);
const ARQ_TENTATIVAS = join('monitor', 'automatico.json');
const agora = new Date();
const dia = carimbo(agora);

interface A {
  id: string;
  user_id: string;
  materia: string;
  texto: string;
  fonte: string | null;
}
interface Outra {
  id: string;
  user_id: string;
  materia: string;
  enunciado: string;
}

const todasPendentes = await sql<QuestaoDoLote>(
  `select ${COLUNAS_DO_LOTE.join(', ')}, atualizada_em
   from public.questoes where status = 'pendente' order by user_id, criada_em`,
);
// O que o dono liberou. Sem a 0012 no banco: nada liberado, com aviso. Outro erro derruba a rodada (nada é negado por engano).
const liberadas = await lerLiberadas();
if (liberadas.aviso) console.log(`AVISO revisões: ${liberadas.aviso}`);
// Tudo o que espera o Monitor: as pendentes e as perguntas liberadas. Daqui para baixo, a fila só olha esta lista.
const esperando = esperandoOMonitor(todasPendentes, liberadas);
// A cota do mês. O que passou dela continua em `esperando` (é fila, só que do mês seguinte), mas não vai a agente nenhum.
const cotas = await lerCotas();
if (cotas.aviso) console.log(`AVISO cota: ${cotas.aviso}`);
const { vai: naCota, passou } = dentroDaCota(esperando, cotas.cotas);
if (passou.length) console.log(`${passou.length} questão(ões) além da cota do mês de ${new Set(passou.map((q) => q.user_id)).size} pessoa(s): fica(m) para o mês seguinte.`);
let pendentes = naCota;
if (OCIOSOS) {
  const ociosas = pessoasOciosas(pendentes, agora, OCIOSOS);
  const ainda = new Set(pendentes.filter((q) => !ociosas.has(q.user_id)).map((q) => q.user_id));
  if (ainda.size) console.log(`${ainda.size} pessoa(s) cadastrou ou editou questão há menos de ${OCIOSOS} min: fica(m) para a próxima checagem.`);
  pendentes = pendentes.filter((q) => ociosas.has(q.user_id));
}
let tentativas: Tentativas = {};
if (AUTOMATICO) {
  tentativas = semAsEditadas(existsSync(ARQ_TENTATIVAS) ? (JSON.parse(readFileSync(ARQ_TENTATIVAS, 'utf8')) as Tentativas) : {}, esperando);
  const r = separarPorTentativa(pendentes.map((q) => q.id), tentativas, agora, regras.esperaMin, regras.tentativas);
  if (r.espera.length) console.log(`${r.espera.length} questão(ões) tentada(s) há menos de ${regras.esperaMin} min: espera(m).`);
  for (const id of r.desistiu) {
    const q = pendentes.find((x) => x.id === id)!;
    console.log(`DESISTIU: questão ${id} (${q.materia}) falhou ${regras.tentativas} vezes na rodada automática. Rode o /monitor à mão e veja o que houve.`);
  }
  const vai = new Set(r.vai);
  pendentes = pendentes.filter((q) => vai.has(q.id));
}
if (!pendentes.length) {
  if (AUTOMATICO) {
    mkdirSync('monitor', { recursive: true });
    writeFileSync(ARQ_TENTATIVAS, JSON.stringify(registrarTentativas(tentativas, [], esperando.map((q) => q.id), agora), null, 2));
  }
  console.log(esperando.length ? 'Nenhuma questão pronta para o Monitor agora.' : 'Nenhuma questão pendente. Nada a fazer.');
  // Sem process.exit(): logo depois de um fetch ele derruba o Node 24 no Windows
  // ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"). O script termina sozinho.
} else {
  await exportarLotes();
}

async function exportarLotes() {
  const usuarios = [...new Set(pendentes.map((q) => q.user_id))];
  const lista = usuarios.map((u) => `'${u}'`).join(',');
  const [aprendizados, outras] = await Promise.all([
    sql<A>(`select id, user_id, materia, texto, fonte from public.aprendizados where user_id in (${lista}) order by criado_em`),
    // Para o Monitor apontar questões parecidas entre as da própria pessoa (só id, matéria e começo do enunciado).
    sql<Outra>(`select id, user_id, materia, left(enunciado, 160) as enunciado from public.questoes where user_id in (${lista})`),
  ]);

  mkdirSync(join('monitor', 'pendentes'), { recursive: true });
  mkdirSync(join('monitor', 'lotes'), { recursive: true });
  mkdirSync(join('monitor', 'comentarios'), { recursive: true });

  const porUsuario = usuarios.map((user_id) => {
    const qs = pendentes.filter((q) => q.user_id === user_id);
    const materias = new Set(qs.map((q) => q.materia));
    return {
      user_id,
      questoes: qs.map(({ user_id: _u, ...q }) => q),
      // O caderno da pessoa nas matérias destas questões: o Monitor liga ao que já existe e não repete.
      aprendizados: aprendizados.filter((a) => a.user_id === user_id && materias.has(a.materia)).map(({ user_id: _u, ...a }) => a),
      outras_questoes: outras.filter((o) => o.user_id === user_id && !qs.some((q) => q.id === o.id)).map(({ user_id: _u, ...o }) => o),
    };
  });

  writeFileSync(join('monitor', 'pendentes', `${dia}.json`), JSON.stringify({ gerado_em: agora.toISOString(), usuarios: porUsuario }, null, 2));

  const criados: string[] = [];
  for (const u of porUsuario) {
    for (let i = 0; i < u.questoes.length; i += PORLOTE) {
      const lote = `${dia}-lote-${criados.length + 1}`;
      writeFileSync(
        join('monitor', 'lotes', `${lote}.json`),
        JSON.stringify({ lote, user_id: u.user_id, questoes: u.questoes.slice(i, i + PORLOTE), aprendizados: u.aprendizados, outras_questoes: u.outras_questoes }, null, 2),
      );
      criados.push(lote);
    }
  }
  if (AUTOMATICO) {
    writeFileSync(ARQ_TENTATIVAS, JSON.stringify(registrarTentativas(tentativas, pendentes.map((q) => q.id), esperando.map((q) => q.id), agora), null, 2));
  }
  const liberadasNoLote = pendentes.filter((q) => q.liberada).length;
  console.log(
    `${pendentes.length} questão(ões) para o Monitor (${liberadasNoLote} liberada(s) pelo dono) de ${usuarios.length} pessoa(s), em ${criados.length} lote(s). Comente só estes:`,
  );
  for (const l of criados) console.log(`  monitor/lotes/${l}.json`);
  console.log('Saída dos agentes: monitor/comentarios/<mesmo nome>.json');
}
