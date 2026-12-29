// Aplica o que os agentes do Monitor comentaram: valida, grava no banco, guarda os aprendizados novos e avisa no celular.
// Uso: npm run monitor:aplicar -- monitor/comentarios/2026-11-17-lote-1.json [outros.json ...]
//      npm run monitor:aplicar -- --todos            todos os arquivos de monitor/comentarios/
//      acrescente --simular para só validar (não grava nem avisa) e --sem-aviso para gravar sem notificar.
// Cada arquivo de comentários precisa do arquivo de mesmo nome em monitor/lotes/ (o que foi exportado), que diz
// o que estava pendente. Item inválido (sem fonte, letra inexistente...) é recusado e vai para monitor/rejeitados/.
// Liberadas pelo dono (revisoes.ts): a questão liberada grava como sempre e fecha a revisão na mesma instrução; a pergunta
// liberada (modo só a pergunta) grava só a resposta no comentário que já existe, sem mexer no caderno, e também fecha a revisão.
// Questão escrita num campo só (separacao.ts): as partes que o agente separou são conferidas contra o texto da pessoa e gravadas
// na mesma instrução do comentário. Se ela editou a questão durante a rodada, nada é gravado e a questão volta para a fila.
// O que está liberado vem do BANCO, lido uma vez por execução, por cima do que o lote diz: um arquivo antigo (exportado antes da
// liberação, ou deixado para trás por uma falha no meio) não nega de novo nem grava sem fechar a revisão.
// O --simular não lê nem grava nada no banco (valida só pelo lote).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createRequire } from 'node:module';
import { lit, sql } from './api.ts';
import { cargaDoAviso, type QuestaoComentada } from './aviso.ts';
import { chaveTexto, textoDaMarca, type ItemSaida, type Pendente } from './esquema.ts';
import { linhaDaMarca, type Marca } from './marcas.ts';
import { lerLiberadas, prepararItem, sqlAtender, sqlDaGravacao, sqlResponderPergunta } from './revisoes.ts';
import { semEdicao, sqlDoComentario } from './separacao.ts';

// web-push é CommonJS: o require evita o problema de importação padrão no vite-node.
const webpush = createRequire(import.meta.url)('web-push') as typeof import('web-push');

const args = process.argv.slice(2);
const SIMULAR = args.includes('--simular');
const SEM_AVISO = args.includes('--sem-aviso');
const APP_URL = (process.env.APP_URL_ESTUDEMAIS ?? 'https://estudemais-wheat.vercel.app/').replace(/\/?$/, '/');
const arquivos = args.includes('--todos')
  ? existsSync(join('monitor', 'comentarios'))
    ? readdirSync(join('monitor', 'comentarios')).filter((f) => f.endsWith('.json')).map((f) => join('monitor', 'comentarios', f))
    : []
  : args.filter((a) => !a.startsWith('--'));
if (!arquivos.length) {
  console.log('Nenhum arquivo de comentários para aplicar.');
  process.exit(0);
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
interface Lote {
  lote: string;
  user_id: string;
  questoes: (Pendente & { assunto_id: string | null })[];
}
interface Existente {
  id: string;
  texto: string;
}

/** user_id -> o que foi comentado, para um único aviso por pessoa. */
const comentadas = new Map<string, QuestaoComentada[]>();
let totalOk = 0;
let totalRecusado = 0;
let totalNovos = 0;
let totalLigados = 0;
let totalNaoComentadas = 0;
let totalMarcas = 0;
let totalPerguntas = 0;

// O que o dono liberou, agora. Sem a 0012 no banco: nada liberado, com aviso; outro erro para tudo antes de gravar.
const liberadasNoBanco = SIMULAR ? null : await lerLiberadas();
if (liberadasNoBanco?.aviso) console.log(`AVISO revisões: ${liberadasNoBanco.aviso}`);

for (const arquivo of arquivos) {
  const nome = basename(arquivo);
  const arqLote = join('monitor', 'lotes', nome);
  if (!existsSync(arqLote)) {
    console.error(`${nome}: falta ${arqLote} (o que foi exportado). Pulando.`);
    continue;
  }
  const lote = JSON.parse(readFileSync(arqLote, 'utf8')) as Lote;
  const saida = JSON.parse(readFileSync(arquivo, 'utf8')) as { itens?: ItemSaida[] };
  const itens = Array.isArray(saida.itens) ? saida.itens : [];
  const porId = new Map(lote.questoes.map((q) => [q.id, q]));
  // O caderno só serve para gravar; a simulação não lê o banco.
  const existentes = SIMULAR ? [] : await sql<Existente>(`select id, texto from public.aprendizados where user_id = ${lit(lote.user_id)}`);
  const chaves = new Map(existentes.map((a) => [chaveTexto(a.texto), a.id]));
  const rejeitados: { item: unknown; erros: string[] }[] = [];

  for (const item of itens) {
    // A questão do lote com a situação do banco por cima (liberada no banco vale mais que o lote), validada.
    const { q, erros } = prepararItem(item, porId.get(String(item?.questao_id)), liberadasNoBanco, lote.user_id);
    if (erros.length || !q) {
      rejeitados.push({ item, erros });
      totalRecusado++;
      console.error(`recusado: ${erros.join('; ')}`);
      continue;
    }
    // Pergunta liberada pelo dono (modo só a pergunta): a resposta entra no comentário que já existe e a revisão fecha junto.
    // Não mexe no caderno; avisa a pessoa como uma questão comentada.
    if (q.liberada === 'pergunta') {
      if (!SIMULAR) {
        const feita = await sql<{ id: string }>(sqlAtender(sqlResponderPergunta(q.id, lote.user_id, item.resposta_pergunta), q.id, 'pergunta'));
        if (!feita.length) {
          console.error(`${q.id}: já não está esperando. Pulando.`);
          continue;
        }
        comentadas.set(lote.user_id, [...(comentadas.get(lote.user_id) ?? []), { id: q.id, materia: q.materia, soPergunta: true }]);
      }
      totalPerguntas++;
      continue;
    }
    const fora = item.fora_do_estudo;
    // Marca da pessoa (tabela só do Monitor): gravada na MESMA instrução que muda a questão.
    const marca: Marca | null = fora ? { user_id: lote.user_id, questao_id: q.id, texto: textoDaMarca(fora.alvo, q), fora } : null;
    if (SIMULAR) {
      if (fora?.alvo === 'questao') totalNaoComentadas++;
      else totalOk++;
      if (marca) {
        totalMarcas++;
        console.log(linhaDaMarca(marca));
      }
      continue;
    }
    // Questão que não é estudo: não comenta, não avisa, não mexe no caderno; só muda o estado e marca a pessoa.
    // (Questão liberada nunca chega aqui: a validação recusa negar de novo.)
    if (fora?.alvo === 'questao' && marca) {
      const feita = await sql<{ id: string }>(
        sqlDaGravacao(
          `update public.questoes set status = 'nao_comentada', comentario_monitor = null, comentada_em = now(), atualizada_em = now()
           where id = ${lit(q.id)} and user_id = ${lit(lote.user_id)} and status = 'pendente'${semEdicao(q)} returning id`,
          q,
          marca,
        ),
      );
      if (!feita.length) {
        console.error(`${q.id}: já não está pendente, ou a pessoa mudou a questão. Pulando.`);
        continue;
      }
      console.log(linhaDaMarca(marca));
      totalNaoComentadas++;
      totalMarcas++;
      continue;
    }
    // Pergunta que não é estudo: o comentário sai normal, sem resposta; o app mostra um texto fixo.
    const comentario = fora?.alvo === 'pergunta' ? { ...item.comentario, pergunta_fora_do_estudo: true } : item.comentario;
    // Só grava se ainda estiver pendente e sem edição desde o lote (a pessoa pode ter apagado ou editado, ou outro lote já ter comentado).
    const update = sqlDoComentario({ q, user_id: lote.user_id, comentario: comentario!, separacao: item.separacao });
    // Questão liberada pelo dono: a mesma gravação (e a marca da pergunta, se houver) fecha a revisão na mesma instrução.
    const feito = await sql<{ id: string }>(sqlDaGravacao(update, q, marca));
    if (!feito.length) {
      console.error(`${q.id}: já não está pendente, ou a pessoa mudou a questão. Pulando.`);
      continue;
    }
    if (marca) {
      console.log(linhaDaMarca(marca));
      totalMarcas++;
    }
    totalOk++;
    comentadas.set(lote.user_id, [...(comentadas.get(lote.user_id) ?? []), { id: q.id, materia: q.materia }]);

    const ligar = new Set<string>((item.aprendizados_existentes ?? []).filter((id) => uuid.test(id) && existentes.some((e) => e.id === id)));
    for (const n of item.aprendizados_novos ?? []) {
      const igual = chaves.get(chaveTexto(n.texto));
      if (igual) {
        ligar.add(igual); // já existe: só liga a esta questão
        continue;
      }
      const assunto = n.assunto_id && uuid.test(n.assunto_id) ? n.assunto_id : q.assunto_id;
      const novo = await sql<{ id: string }>(
        `insert into public.aprendizados (user_id, materia, assunto_id, texto, fonte, questoes, origem)
         values (${lit(lote.user_id)}, ${lit(q.materia)}, ${lit(assunto)}, ${lit(n.texto.trim())}, ${lit(n.fonte.trim())}, array[${lit(q.id)}]::uuid[], 'monitor') returning id`,
      );
      chaves.set(chaveTexto(n.texto), novo[0].id);
      existentes.push({ id: novo[0].id, texto: n.texto });
      totalNovos++;
    }
    for (const id of ligar) {
      await sql(`update public.aprendizados set questoes = array_append(questoes, ${lit(q.id)}::uuid) where id = ${lit(id)} and user_id = ${lit(lote.user_id)} and not (${lit(q.id)}::uuid = any(questoes))`);
      totalLigados++;
    }
  }

  if (!SIMULAR) {
    if (rejeitados.length) {
      mkdirSync(join('monitor', 'rejeitados'), { recursive: true });
      writeFileSync(join('monitor', 'rejeitados', nome), JSON.stringify(rejeitados, null, 2));
    }
    mkdirSync(join('monitor', 'aplicados'), { recursive: true });
    renameSync(arquivo, join('monitor', 'aplicados', nome));
  }
}

// Avisos no celular, COM texto (Web Push com conteúdo: usa as chaves p256dh e auth guardadas em inscricoes_push).
let avisos = 0;
let inscricoesApagadas = 0;
if (!SIMULAR && !SEM_AVISO && comentadas.size) {
  const publica = process.env.VAPID_PUBLIC_KEY;
  const jwk = process.env.VAPID_PRIVATE_JWK ? (JSON.parse(process.env.VAPID_PRIVATE_JWK) as { d?: string }) : null;
  if (!publica || !jwk?.d) console.error('Faltam VAPID_PUBLIC_KEY e VAPID_PRIVATE_JWK: as questões foram comentadas, mas ninguém foi avisado.');
  else {
    // A biblioteca pede a chave privada crua em base64url: é o campo "d" do JWK.
    webpush.setVapidDetails('https://estudemais-wheat.vercel.app/', publica, jwk.d);
    for (const [user_id, lista] of comentadas) {
      const subs = await sql<{ endpoint: string; p256dh: string; auth: string }>(
        `select endpoint, p256dh, auth from public.inscricoes_push where user_id = ${lit(user_id)} and app = 'estudemais'`,
      );
      const carga = JSON.stringify(cargaDoAviso(lista, APP_URL));
      for (const s of subs) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 86400 });
          avisos++;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await sql(`delete from public.inscricoes_push where endpoint = ${lit(s.endpoint)}`);
            inscricoesApagadas++;
          } else console.error(`aviso não enviado (${status ?? 'sem resposta'})`);
        }
      }
    }
  }
}

console.log(
  `${SIMULAR ? '[simulação] ' : ''}${totalOk} comentário(s) ${SIMULAR ? 'válido(s)' : 'gravado(s)'}, ${totalPerguntas} pergunta(s) liberada(s) ${SIMULAR ? 'válida(s)' : 'respondida(s)'}, ${totalNaoComentadas} não comentada(s) (não é estudo), ${totalMarcas} marca(s) de fora do estudo, ${totalRecusado} recusado(s), ${totalNovos} aprendizado(s) novo(s), ${totalLigados} ligado(s) a aprendizados existentes, ${avisos} aviso(s) enviado(s), ${inscricoesApagadas} inscrição(ões) vencida(s) apagada(s).`,
);
