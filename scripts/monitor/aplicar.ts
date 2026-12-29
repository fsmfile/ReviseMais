// Aplica o que os agentes do Monitor comentaram: valida, grava no banco, guarda os aprendizados novos e avisa no celular.
// Uso: npm run monitor:aplicar -- monitor/comentarios/2026-11-17-lote-1.json [outros.json ...]
//      npm run monitor:aplicar -- --todos            todos os arquivos de monitor/comentarios/
//      acrescente --simular para só validar (não grava nem avisa) e --sem-aviso para gravar sem notificar.
//      npm run monitor:aplicar -- --retomar          só o que ficou pela metade há mais de 10 min (a rodada automática sem lote novo)
// Um problema num arquivo não para os outros (retomada.ts): JSON estragado vira .invalido; o que parou no meio fica para rodar de
// novo, que completa os aprendizados e o aviso sem repetir o comentário. O arquivo só vai para aplicados/ depois do aviso.
// As linhas `AVISO aplicar:` vão para o arquivo de avisos (agendado.ps1).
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
import { cargaDoAviso, LIMITE_AVISO_MS, type QuestaoComentada } from './aviso.ts';
import { chaveTexto, textoDaMarca, type ItemSaida, type Pendente } from './esquema.ts';
import { linhaDaMarca, type Marca } from './marcas.ts';
import { lerLiberadas, prepararItem, sqlAtender, sqlDaGravacao, sqlResponderPergunta } from './revisoes.ts';
import { apagarAndamento, gravarAndamento, lerAndamento, paraRetomar, separarEstragado, sqlJaGravada, sqlJaRespondida, type Andamento } from './retomada.ts';
import { comentarioAGravar, semEdicao, sqlDoComentario } from './separacao.ts';

// web-push é CommonJS: o require evita o problema de importação padrão no vite-node.
const webpush = createRequire(import.meta.url)('web-push') as typeof import('web-push');

const args = process.argv.slice(2);
const SIMULAR = args.includes('--simular');
const SEM_AVISO = args.includes('--sem-aviso');
const RETOMAR = args.includes('--retomar');
const APP_URL = (process.env.APP_URL_ESTUDEMAIS ?? 'https://estudemais-wheat.vercel.app/').replace(/\/?$/, '/');
const arquivos = RETOMAR
  ? paraRetomar()
  : args.includes('--todos')
    ? existsSync(join('monitor', 'comentarios'))
      ? readdirSync(join('monitor', 'comentarios')).filter((f) => f.endsWith('.json')).map((f) => join('monitor', 'comentarios', f))
      : []
    : args.filter((a) => !a.startsWith('--'));
// Sem process.exit(): sem arquivos, nada abaixo toca no banco. O --retomar sem nada a fazer fica calado.
if (!arquivos.length && !RETOMAR) console.log('Nenhum arquivo de comentários para aplicar.');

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

/** Um arquivo começado nesta execução: o que ele comentou e se chegou ao fim. */
interface Arquivo {
  nome: string;
  caminho: string;
  user_id: string;
  andamento: Andamento;
  comentadas: QuestaoComentada[];
  completo: boolean;
}
const processados: Arquivo[] = [];
const emUmaLinha = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 300);
let totalOk = 0;
let totalRecusado = 0;
let totalNovos = 0;
let totalLigados = 0;
let totalNaoComentadas = 0;
let totalMarcas = 0;
let totalPerguntas = 0;
let totalRetomadas = 0;

// O que o dono liberou, agora. Sem a 0012 no banco: nada liberado, com aviso; outro erro para tudo antes de gravar.
const liberadasNoBanco = !arquivos.length || SIMULAR ? null : await lerLiberadas();
if (liberadasNoBanco?.aviso) console.log(`AVISO revisões: ${liberadasNoBanco.aviso}`);

for (const arquivo of arquivos) {
  const nome = basename(arquivo);
  const arqLote = join('monitor', 'lotes', nome);
  if (!existsSync(arqLote)) {
    console.error(`${nome}: falta ${arqLote} (o que foi exportado). Pulando.`);
    if (!SIMULAR) apagarAndamento(nome); // sem o lote não há o que retomar
    continue;
  }
  let lote: Lote;
  let itens: ItemSaida[];
  let estragado = 'o lote não é um JSON válido';
  try {
    lote = JSON.parse(readFileSync(arqLote, 'utf8')) as Lote;
    estragado = 'o arquivo não é um JSON válido com a lista itens';
    const saida = JSON.parse(readFileSync(arquivo, 'utf8')) as { itens?: unknown } | null;
    if (!Array.isArray(saida?.itens)) throw new Error('sem a lista itens');
    itens = saida.itens as ItemSaida[];
  } catch {
    // O erro do JSON.parse traz um trecho do arquivo (texto da pessoa): não vai para a tela, o log nem o Claude.
    if (!SIMULAR) {
      console.error(`AVISO aplicar: ${nome}: ${estragado}; guardado como ${separarEstragado(arquivo)}, sem apagar. Nada dele foi gravado: as questões voltam para a fila pela regra de tentativas.`);
      apagarAndamento(nome);
    } else if (estragado.startsWith('o arquivo')) {
      // Na conferência vira recusado: a chamada de correção do Claude grava o arquivo de novo.
      console.error(`recusado: ${nome}: ${estragado}; grave de novo o arquivo inteiro, com todos os itens do lote`);
      totalRecusado++;
    } else console.error(`${nome}: ${estragado}`);
    continue;
  }
  const antes = SIMULAR ? null : lerAndamento(nome);
  const retomada = antes !== null;
  const arq: Arquivo = { nome, caminho: arquivo, user_id: lote.user_id, andamento: { vezes: (antes?.vezes ?? 0) + 1, avisadas: antes?.avisadas ?? [] }, comentadas: [], completo: false };
  if (!SIMULAR) {
    gravarAndamento(nome, arq.andamento); // antes da primeira gravação: se morrer no meio, a marca fica
    processados.push(arq);
  }
  try {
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
          let avisar = true;
          if (!feita.length) {
            const ja = retomada ? await sql<{ lida_em: string | null }>(sqlJaRespondida(q.id, lote.user_id, item.resposta_pergunta)) : [];
            if (!ja.length) {
              console.error(`${q.id}: já não está esperando. Pulando.`);
              continue;
            }
            console.log(`retomada: ${q.id} já estava respondida; completando o que faltou.`);
            avisar = !ja[0].lida_em; // quem já abriu não precisa de aviso
            totalRetomadas++;
          } else totalPerguntas++;
          if (avisar) arq.comentadas.push({ id: q.id, materia: q.materia, soPergunta: true });
        } else totalPerguntas++;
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
      let avisar = true;
      if (!feito.length) {
        // Só num arquivo que já tinha sido começado: o comentário é o desta questão? Então faltou o resto.
        const { comentario: gravado } = comentarioAGravar({ q, comentario: comentario!, separacao: item.separacao });
        const ja = retomada ? await sql<{ lida_em: string | null }>(sqlJaGravada(q.id, lote.user_id, gravado)) : [];
        if (!ja.length) {
          console.error(`${q.id}: já não está pendente, ou a pessoa mudou a questão. Pulando.`);
          continue;
        }
        console.log(`retomada: ${q.id} já estava gravada; completando o que faltou.`);
        avisar = !ja[0].lida_em;
        totalRetomadas++;
      } else totalOk++;
      if (marca) {
        console.log(linhaDaMarca(marca));
        totalMarcas++;
      }
      if (avisar) arq.comentadas.push({ id: q.id, materia: q.materia });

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

    if (!SIMULAR && rejeitados.length) {
      mkdirSync(join('monitor', 'rejeitados'), { recursive: true });
      writeFileSync(join('monitor', 'rejeitados', nome), JSON.stringify(rejeitados, null, 2));
    }
    arq.completo = true;
  } catch (e) {
    process.exitCode = 1;
    console.error(`AVISO aplicar: ${nome}: parou no meio (${emUmaLinha(e)}); o arquivo fica em monitor/comentarios/ para rodar de novo.`);
  }
}

// Avisos no celular, COM texto (Web Push com conteúdo: usa as chaves p256dh e auth guardadas em inscricoes_push).
// Um por pessoa; uma falha (envio, inscrição, chave) não impede os outros. Depois do aviso, o arquivo vai para aplicados/.
let avisos = 0;
let inscricoesApagadas = 0;

/** false = não dá para avisar ninguém (chaves ausentes ou com defeito). */
function prepararEnvio(): boolean {
  try {
    const publica = process.env.VAPID_PUBLIC_KEY;
    const jwk = process.env.VAPID_PRIVATE_JWK ? (JSON.parse(process.env.VAPID_PRIVATE_JWK) as { d?: string }) : null;
    if (!publica || !jwk?.d) throw new Error('faltam VAPID_PUBLIC_KEY e VAPID_PRIVATE_JWK');
    // A biblioteca pede a chave privada crua em base64url: é o campo "d" do JWK.
    webpush.setVapidDetails('https://estudemais-wheat.vercel.app/', publica, jwk.d);
    return true;
  } catch (e) {
    console.error(`AVISO aplicar: as questões foram comentadas, mas ninguém foi avisado (${e instanceof SyntaxError ? 'VAPID_PRIVATE_JWK não é um JSON' : emUmaLinha(e)}).`);
    return false;
  }
}

async function avisar(user_id: string, lista: QuestaoComentada[]): Promise<void> {
  const subs = await sql<{ endpoint: string; p256dh: string; auth: string }>(
    `select endpoint, p256dh, auth from public.inscricoes_push where user_id = ${lit(user_id)} and app = 'estudemais'`,
  );
  const carga = JSON.stringify(cargaDoAviso(lista, APP_URL));
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 86400, timeout: LIMITE_AVISO_MS });
      avisos++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status !== 404 && status !== 410) console.error(`aviso não enviado (${status ?? 'sem resposta'})`);
      else {
        try {
          await sql(`delete from public.inscricoes_push where endpoint = ${lit(s.endpoint)}`);
          inscricoesApagadas++;
        } catch {
          console.error('inscrição vencida não apagada; fica para a próxima');
        }
      }
    }
  }
}

const porPessoa = new Map<string, Arquivo[]>();
for (const a of processados) porPessoa.set(a.user_id, [...(porPessoa.get(a.user_id) ?? []), a]);
const podeAvisar = !SEM_AVISO && processados.some((a) => a.comentadas.length) && prepararEnvio();

for (const [user_id, dela] of porPessoa) {
  const lista = dela.flatMap((a) => a.comentadas.filter((c) => !a.andamento.avisadas.includes(c.id)));
  if (podeAvisar && lista.length) {
    try {
      await avisar(user_id, lista);
      for (const a of dela) a.andamento.avisadas.push(...a.comentadas.map((c) => c.id));
    } catch (e) {
      // Nem chegou a enviar (não leu as inscrições): os arquivos ficam para rodar de novo.
      for (const a of dela) a.completo = false;
      process.exitCode = 1;
      console.error(`AVISO aplicar: não consegui avisar a pessoa ${user_id.slice(0, 8)} (${emUmaLinha(e)}); os arquivos dela ficam para rodar de novo.`);
    }
  }
  for (const a of dela) {
    if (a.completo) {
      mkdirSync(join('monitor', 'aplicados'), { recursive: true });
      renameSync(a.caminho, join('monitor', 'aplicados', a.nome));
      apagarAndamento(a.nome);
    } else gravarAndamento(a.nome, a.andamento);
  }
}

if (arquivos.length) console.log(
  `${SIMULAR ? '[simulação] ' : ''}${totalOk} comentário(s) ${SIMULAR ? 'válido(s)' : 'gravado(s)'}, ${totalPerguntas} pergunta(s) liberada(s) ${SIMULAR ? 'válida(s)' : 'respondida(s)'}, ${totalNaoComentadas} não comentada(s) (não é estudo), ${totalMarcas} marca(s) de fora do estudo, ${totalRecusado} recusado(s), ${totalNovos} aprendizado(s) novo(s), ${totalLigados} ligado(s) a aprendizados existentes, ${avisos} aviso(s) enviado(s), ${inscricoesApagadas} inscrição(ões) vencida(s) apagada(s).${totalRetomadas ? ` ${totalRetomadas} retomada(s) de uma execução que parou no meio.` : ''}`,
);
