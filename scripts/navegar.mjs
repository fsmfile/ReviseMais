// Abre o app de verdade num navegador sem janela (Edge ou Chrome já instalado, pelo
// protocolo de depuração) e fotografa cada tela em celular, tablet e PC, com dados de exemplo.
//
//   npm run navegar                 todas as telas, nos três tamanhos
//   npm run navegar -- hoje,plano   só essas telas
//   npm run navegar -- --escuro     no tema escuro
//   npm run navegar -- questoes,questoes-revisao --aparelhos=celular,pequeno --saida=C:/pasta
//                                   só esses aparelhos (pequeno = celular de 320 px, fora do padrão) e as fotos em outra pasta
//
// Saída: capturas/<tela>-<aparelho>.png e capturas/relatorio.txt (rolagem para o lado,
// botões pequenos demais para o dedo e erros de console). O app roda em "modo local"
// (sem Supabase), então nada toca os dados de verdade.
import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const ESCURO = args.includes('--escuro');
const pedido = args.find((a) => !a.startsWith('--')) ?? 'tudo';
// --sessao=arquivo.json: navega LOGADO no Supabase de verdade com uma sessão já criada (conta de teste), em vez do modo local.
// O arquivo tem { chave, sessao } (chave do localStorage e a sessão do login). --hash=#/questao/ID,#/questoes fotografa essas telas.
const SESSAO = args.find((a) => a.startsWith('--sessao='))?.slice(9);
const HASHES = (args.find((a) => a.startsWith('--hash='))?.slice(7) ?? '#/questoes').split(',');
const quer = (n) => pedido === 'tudo' || pedido.split(',').includes(n);

const PORTA_APP = 5331;
const PORTA_CDP = 9345;
const URL_APP = `http://localhost:${PORTA_APP}/`;
const saida = args.find((a) => a.startsWith('--saida='))?.slice(8) || join(process.cwd(), 'capturas');
mkdirSync(saida, { recursive: true });
if (pedido === 'tudo') for (const f of readdirSync(saida)) if (f.endsWith('.png')) rmSync(join(saida, f));

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const matar = (p) => {
  try {
    if (process.platform === 'win32') execSync(`taskkill /pid ${p.pid} /T /F`, { stdio: 'ignore' });
    else p.kill();
  } catch {
    /* já encerrado */
  }
};

// ── Dados de exemplo (datas relativas a hoje) ──
const dia = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function dadosExemplo() {
  const planos = [
    { id: 'p1', nome: 'OAB 46º Exame', orgao: 'OAB', cor: '#2459c4', ordem: 0, pdf_path: null, data_prova: dia(74) },
    { id: 'p2', nome: 'PGE-RJ 2026 Residência Jurídica', orgao: 'PGE-RJ', cor: '#1baf7a', ordem: 1, pdf_path: null, data_prova: dia(120) },
    { id: 'p3', nome: 'TRF3 2026 Analista Judiciário', orgao: 'TRF3', cor: '#eb6834', ordem: 2, pdf_path: null, data_prova: null },
  ];
  const base = {
    p1: {
      'Ética Profissional': ['Estatuto da Advocacia: atividade de advocacia', 'Direitos e prerrogativas do advogado', 'Inscrição na OAB', 'Sociedade de advogados', 'Honorários advocatícios', 'Incompatibilidades e impedimentos', 'Infrações e sanções disciplinares', 'Processo disciplinar', 'Publicidade profissional (Provimento 205/2021)'],
      'Direito Constitucional': ['Controle de constitucionalidade: ação direta de inconstitucionalidade, ação declaratória de constitucionalidade e arguição de descumprimento de preceito fundamental', 'Direitos e garantias fundamentais', 'Nacionalidade e direitos políticos', 'Organização do Estado', 'Processo legislativo', 'Remédios constitucionais'],
      'Direito Civil': ['Parte geral: pessoas, bens e fatos jurídicos', 'Obrigações', 'Contratos', 'Responsabilidade civil', 'Direito das coisas', 'Família', 'Sucessões'],
      'Direito Processual Civil': ['Normas fundamentais', 'Competência', 'Citação e intimação', 'Tutela provisória', 'Recursos'],
      'Direito Penal': ['Aplicação da lei penal', 'Teoria do crime', 'Desistência voluntária e arrependimento eficaz', 'Penas'],
    },
    p2: {
      'Direito Constitucional': ['Controle de constitucionalidade', 'Direitos e garantias fundamentais', 'Organização do Estado', 'Advocacia pública'],
      'Direito Administrativo': ['Atos administrativos', 'Licitações e contratos (Lei 14.133/2021)', 'Responsabilidade civil do Estado', 'Servidores públicos', 'Improbidade administrativa'],
      'Direito Tributário': ['Sistema tributário nacional', 'Obrigação e crédito tributário', 'Execução fiscal'],
    },
    p3: {
      'Direito Administrativo': ['Atos administrativos', 'Poderes administrativos', 'Processo administrativo federal'],
      'Direito Processual Civil': ['Competência', 'Recursos', 'Cumprimento de sentença'],
    },
  };
  const disciplinas = [];
  const assuntos = [];
  for (const [pid, discs] of Object.entries(base)) {
    Object.entries(discs).forEach(([nome, lista], i) => {
      const did = `${pid}-d${i}`;
      disciplinas.push({ id: did, plano_id: pid, nome, ordem: i, cor: null });
      lista.forEach((n, j) => assuntos.push({ id: `${did}-a${j}`, disciplina_id: did, codigo: `${i + 1}.${j + 1}`, nome: n, nivel: 1, ordem: j, cor: null }));
    });
  }
  const estudos = [];
  const revisoes = [];
  const sessoes = [];
  const INTERVALOS = { '48h': 2, '7d': 7, '2m': 60, '6m': 180 };
  const estudar = (aid, diasAtras, pct, feitas) => {
    const eid = `e-${aid}`;
    estudos.push({ id: eid, assunto_id: aid, data: dia(-diasAtras), percentual: pct, questoes: 20, observacao: null });
    Object.entries(INTERVALOS).forEach(([tipo, n], k) => {
      const feita = k < feitas;
      revisoes.push({ id: `r-${aid}-${tipo}`, estudo_id: eid, assunto_id: aid, tipo, data_prevista: dia(n - diasAtras), concluida_em: feita ? dia(n - diasAtras) : null, percentual: feita ? Math.min(100, pct + 5 * (k + 1)) : null, questoes: feita ? 15 : null });
    });
  };
  // Ética: quase tudo estudado, com revisões em vários estados.
  estudar('p1-d0-a0', 30, 70, 2);
  estudar('p1-d0-a1', 21, 65, 2);
  estudar('p1-d0-a2', 12, 80, 1); // 7d atrasada
  estudar('p1-d0-a3', 9, 55, 1);  // 7d atrasada
  estudar('p1-d0-a4', 7, 90, 1);  // 7d vence hoje
  estudar('p1-d0-a5', 2, 60, 0);  // 48h vence hoje
  estudar('p1-d0-a6', 5, 45, 0);  // 48h atrasada
  estudar('p1-d1-a0', 2, 75, 0);
  estudar('p1-d1-a1', 14, 85, 2);
  estudar('p1-d1-a2', 4, 50, 1);
  estudar('p1-d2-a0', 1, 62, 0);
  estudar('p1-d2-a6', 16, 72, 2);
  estudar('p2-d1-a0', 3, 68, 1);
  estudar('p2-d1-a1', 6, 40, 0);
  estudar('p2-d0-a0', 2, 75, 0);
  // "Organização do Estado" estudado na OAB e na PGE há 12 dias, sem revisar: 48h e 1 semana vencidas nos dois (assunto repetido).
  estudar('p1-d1-a3', 12, 60, 0);
  estudar('p2-d0-a2', 12, 70, 0);
  const tipos = ['teoria', 'questoes', 'revisao', 'lei_seca', 'videoaula'];
  const materias = [['p1', 'p1-d0', 'Ética Profissional'], ['p1', 'p1-d1', 'Direito Constitucional'], ['p1', 'p1-d2', 'Direito Civil'], ['p2', 'p2-d1', 'Direito Administrativo'], ['p1', 'p1-d4', 'Direito Penal']];
  let n = 0;
  for (let d = 0; d < 45; d++) {
    if (d % 7 === 5) continue;
    const quantas = 1 + ((d * 3) % 3);
    for (let k = 0; k < quantas; k++) {
      const [pid, did, materia] = materias[(d + k * 2) % materias.length];
      const dur = 1500 + ((d * 37 + k * 911) % 4200);
      sessoes.push({ id: `s${n++}`, plano_id: pid, disciplina_id: did, assunto_id: `${did}-a${(d + k) % 3}`, materia, tipo: tipos[(d + k) % tipos.length], data: dia(-d), inicio: `${dia(-d)}T${String(8 + k * 4).padStart(2, '0')}:30:00`, duracao_seg: dur, questoes: k === 1 ? 20 : null, acertos: k === 1 ? 12 + (d % 7) : null, observacao: k === 0 && d % 4 === 0 ? 'Li os artigos e fiz o resumo' : null });
    }
  }
  return { planos, disciplinas, assuntos, estudos, revisoes, sessoes };
}

// Sobras de uma rodada interrompida (servidor ou navegador ainda na porta) travariam esta.
if (process.platform === 'win32') {
  for (const porta of [PORTA_APP, PORTA_CDP]) {
    try {
      execSync(`powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${porta} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { taskkill /pid $_.OwningProcess /T /F }"`, { stdio: 'ignore' });
    } catch {
      /* nada na porta */
    }
  }
}

function lerEnvPublico() {
  const t = readFileSync('.env.production', 'utf8');
  const v = (n) => t.match(new RegExp(`^${n}=(.*)$`, 'm'))?.[1].trim() ?? '';
  return { VITE_SUPABASE_URL: v('VITE_SUPABASE_URL'), VITE_SUPABASE_ANON_KEY: v('VITE_SUPABASE_ANON_KEY') };
}

// ── Servidor de desenvolvimento, em modo local ──
const servidor = spawn(`npx vite --port ${PORTA_APP} --strictPort`, {
  shell: true,
  stdio: 'ignore',
  env: { ...process.env, ...(SESSAO ? lerEnvPublico() : { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }) },
});
let noAr = false;
for (let i = 0; i < 80 && !noAr; i++) {
  await dormir(500);
  noAr = await fetch(URL_APP).then((r) => r.ok, () => false);
}
if (!noAr) {
  matar(servidor);
  throw new Error(`O servidor não subiu na porta ${PORTA_APP} (ela pode estar em uso).`);
}

const navegador = [
  process.env.NAVEGADOR,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((c) => c && existsSync(c));
if (!navegador) {
  matar(servidor);
  throw new Error('Não achei Edge nem Chrome. Informe o caminho na variável NAVEGADOR.');
}
const proc = spawn(navegador, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${PORTA_CDP}`, `--user-data-dir=${join(tmpdir(), `estudemais-navegar-${process.pid}`)}`, 'about:blank'], { stdio: 'ignore' });

let alvo;
for (let i = 0; i < 100 && !alvo; i++) {
  await dormir(300);
  alvo = await fetch(`http://127.0.0.1:${PORTA_CDP}/json`).then((r) => r.json(), () => []).then((l) => l.find((t) => t.type === 'page'));
}
if (!alvo) {
  matar(proc);
  matar(servidor);
  throw new Error('O navegador sem janela não respondeu.');
}
const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const espera = new Map();
const erros = [];
const cmd = (method, params = {}) =>
  new Promise((r) => {
    const id = ++seq;
    espera.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && espera.has(d.id)) espera.get(d.id)(d);
  if (d.method === 'Runtime.exceptionThrown') erros.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') erros.push('console: ' + d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
  if (d.method === 'Page.javascriptDialogOpening') void cmd('Page.handleJavaScriptDialog', { accept: true });
};
const js = async (expression) => {
  const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) erros.push('eval: ' + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text));
  return r.result?.result?.value;
};
await cmd('Runtime.enable');
await cmd('Page.enable');
if (ESCURO) await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });

const relatorio = [];
const nota = (...a) => {
  const linha = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  relatorio.push(linha);
  console.log(linha);
};

const TODOS_APARELHOS = [
  { nome: 'celular', largura: 390, altura: 844, toque: true },
  { nome: 'tablet', largura: 820, altura: 1180, toque: true },
  { nome: 'pc', largura: 1440, altura: 900, toque: false },
  // Celular estreito (iPhone SE de 1ª geração e Androids pequenos): só quando pedido em --aparelhos.
  { nome: 'pequeno', largura: 320, altura: 640, toque: true },
];
const PEDIDOS = args.find((a) => a.startsWith('--aparelhos='))?.slice(12).split(',') ?? ['celular', 'tablet', 'pc'];
const APARELHOS = TODOS_APARELHOS.filter((a) => PEDIDOS.includes(a.nome));

/** Mede o que costuma dar errado: rolagem para o lado e alvos de toque pequenos. */
const MEDIR = `(() => {
  const de = document.documentElement;
  const pequenos = [];
  for (const el of document.querySelectorAll('a[href], button, select, input, summary, [role=button]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (el.closest('p, li.linha-texto')) continue;
    if (r.height < 36 || r.width < 36) pequenos.push((el.className || el.tagName).toString().slice(0, 30) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  const vaza = [];
  for (const el of document.querySelectorAll('main *, header *')) {
    const r = el.getBoundingClientRect();
    if (r.right > de.clientWidth + 1 && r.width > 0 && !el.closest('.abas, .rolagem, .mapa')) { vaza.push((el.className || el.tagName).toString().slice(0, 30)); if (vaza.length > 4) break; }
  }
  return { horizontal: de.scrollWidth > de.clientWidth + 1, altura: de.scrollHeight, pequenos: [...new Set(pequenos)].slice(0, 12), totalPequenos: pequenos.length, vaza };
})()`;

async function foto(nome, aparelho) {
  await dormir(350);
  const m = await js(MEDIR);
  const { result } = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: aparelho.largura, height: Math.min(m.altura, 5000), scale: 1 } });
  writeFileSync(join(saida, `${nome}-${aparelho.nome}${ESCURO ? '-escuro' : ''}.png`), Buffer.from(result.data, 'base64'));
  nota(`${nome} [${aparelho.nome}]`, { horizontal: m.horizontal, altura: m.altura, pequenos: m.totalPequenos, ex: m.pequenos.slice(0, 6), vaza: m.vaza });
}
/** Foto só do que está na tela (para menus e janelas fixas). */
async function fotoTela(nome, aparelho) {
  await dormir(350);
  const { result } = await cmd('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(saida, `${nome}-${aparelho.nome}${ESCURO ? '-escuro' : ''}.png`), Buffer.from(result.data, 'base64'));
  nota(`${nome} [${aparelho.nome}] (só a tela)`);
}
/** Espera o app montar (o primeiro carregamento do servidor de desenvolvimento demora). */
const esperarApp = async () => {
  for (let i = 0; i < 150; i++) {
    if (await js(`!!document.querySelector('.casca') && !document.querySelector('main .carregando')`)) return;
    await dormir(400);
  }
  nota('!! o app não apareceu');
};
const ir = async (hash) => {
  await js(`location.hash = ${JSON.stringify(hash)}`);
  await dormir(450);
  await js('window.scrollTo(0, 0)');
};
const clicar = (seletor, texto) =>
  js(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(seletor)})]; const el = ${texto ? `els.find((e) => e.textContent.includes(${JSON.stringify(texto)}))` : 'els[0]'}; if (!el) return false; el.click(); return true; })()`);

/** Questões de exemplo para as telas de Minhas questões (comentada e nova, pendente, comentada e lida, negadas e as revisões). */
function questoesExemplo() {
  const t = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const base = { plano_id: 'p1', disciplina_id: null, assunto_id: null, banca: 'FGV', prova: '41º Exame de Ordem', formato: 'multipla', criada_em: t(3), atualizada_em: t(3), lida_em: null, comentada_em: null, comentario_monitor: null };
  const alts = (...x) => x.map((texto, i) => ({ letra: 'ABCD'[i], texto }));
  const q1 = {
    ...base, id: 'q1', protocolo: 'EM-7K3QX', materia: 'Direito Constitucional', status: 'comentada', comentada_em: t(1), marcada: 'B', gabarito: 'C',
    enunciado: 'João, servidor público, teve a remoção negada sem motivação. O prazo para impetrar mandado de segurança contra o ato conta-se a partir de quando, e qual é a sua natureza?',
    alternativas: alts('Da ciência do ato, prazo prescricional de 120 dias.', 'Do ato, prazo de 5 anos.', 'Da ciência do ato, prazo decadencial de 120 dias.', 'Da decisão final do recurso administrativo, sempre.'),
    comentario: 'Errei porque confundi com o prazo da ação popular. Estudei que o MS tem prazo de 120 dias, contado da ciência do ato, e que o prazo não se suspende nem se interrompe.',
    comentario_monitor: {
      versao: 1, resposta_oficial: { letra: 'C', confere: true },
      alternativas: [
        { letra: 'A', correta: false, explicacao: 'O prazo é de 120 dias, mas é decadencial, não prescricional.' },
        { letra: 'B', correta: false, explicacao: 'Cinco anos é prazo de outra ação; o do mandado de segurança é de 120 dias (Lei 12.016/09, art. 23).' },
        { letra: 'C', correta: true, explicacao: 'Art. 23 da Lei 12.016/09: 120 dias, contados da ciência do ato impugnado; a jurisprudência o trata como decadencial.' },
        { letra: 'D', correta: false, explicacao: 'Recurso administrativo com efeito suspensivo pode alterar o termo inicial, mas não é regra sempre.' },
      ],
      sobre_o_que_voce_escreveu: { acertou: ['Prazo de 120 dias, contado da ciência do ato.', 'O prazo não se suspende nem se interrompe.'], ajustar: ['Faltou dizer que o prazo é decadencial: é isso que o torna improrrogável.'], faltou: ['Súmula 632 do STF: é constitucional lei que fixa prazo de decadência para o mandado de segurança.'] },
      complemento: ['A banca costuma trocar decadencial por prescricional nas alternativas.', 'Impetração fora do prazo não impede a ação ordinária, só fecha a via do mandado.'],
      parecidas: [{ questao_id: 'q3', motivo: 'também trata de prazo e de sua natureza' }],
      fontes: [{ referencia: 'Lei 12.016/09, art. 23', url: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2009/lei/l12016.htm' }, { referencia: 'Súmula 632 do STF' }],
    },
  };
  const q2 = { ...base, id: 'q2', protocolo: 'EM-3RT8B', materia: 'Ética Profissional', status: 'pendente', criada_em: t(0), atualizada_em: t(0), marcada: 'A', gabarito: 'A', banca: null, prova: null,
    enunciado: 'O advogado pode receber honorários em bens do cliente?', alternativas: alts('Sim, desde que ajustado.', 'Nunca.', 'Só com autorização da OAB.'), comentario: 'Lembrei do CED, art. 50.' };
  const q3 = { ...base, id: 'q3', protocolo: 'EM-9JD2V', materia: 'Direito Constitucional', status: 'comentada', criada_em: t(8), comentada_em: t(6), lida_em: t(5), marcada: 'C', gabarito: 'C', formato: 'certo_errado', banca: 'Cebraspe', prova: null,
    enunciado: 'O habeas corpus é cabível contra punição disciplinar militar.', alternativas: [{ letra: 'C', texto: 'Certo' }, { letra: 'E', texto: 'Errado' }], comentario: 'Só quanto à legalidade, não ao mérito.',
    comentario_monitor: { versao: 1, resposta_oficial: { letra: 'E', confere: false, observacao: 'Pela CF, art. 142, § 2º, não cabe habeas corpus em relação a punições disciplinares militares, mas o STF admite quanto à legalidade.' }, alternativas: [], sobre_o_que_voce_escreveu: { acertou: [], ajustar: ['O gabarito informado parece divergir do texto constitucional.'], faltou: [] }, complemento: [], parecidas: [], fontes: [{ referencia: 'CF, art. 142, § 2º' }], duvida: 'Se a banca considerou a leitura jurisprudencial, o gabarito pode ser outro.' } };
  const q4 = { ...base, id: 'q4', protocolo: 'EM-6MZ5C', materia: 'Direito Penal', status: 'comentada', criada_em: t(2), atualizada_em: t(2), comentada_em: t(0), marcada: 'B', gabarito: 'B', prova: null, banca: 'FGV',
    enunciado: 'Ao perceber que a vítima ainda respirava, o agente socorre-a por conta própria e impede a morte. Qual é a consequência para o agente, que já havia ferido a vítima com intenção de matá-la?',
    alternativas: alts('Responde por tentativa de homicídio.', 'Responde só pelos atos já praticados (lesão corporal), por arrependimento eficaz.', 'Fica isento de qualquer pena.', 'Responde por homicídio consumado.'),
    comentario: 'Acertei porque lembrei do arrependimento eficaz do art. 15.',
    pergunta: 'Nos comentários do site todo mundo ficou em dúvida se o caso era injúria ou calúnia. Qual é a diferença?',
    comentario_monitor: { versao: 1, resposta_oficial: { letra: 'B', confere: true },
      alternativas: [{ letra: 'A', correta: false, explicacao: 'O arrependimento eficaz afasta a tentativa: CP, art. 15.' }, { letra: 'B', correta: true, explicacao: 'Art. 15 do CP: responde só pelos atos já praticados.' }, { letra: 'C', correta: false, explicacao: 'Não fica isento: responde pelos atos já praticados.' }, { letra: 'D', correta: false, explicacao: 'Não houve consumação, o resultado foi impedido.' }],
      sobre_o_que_voce_escreveu: { acertou: ['Art. 15 do CP, arrependimento eficaz.'], ajustar: [], faltou: ['A diferença para a desistência voluntária: aqui o agente já esgotou os atos de execução.'] },
      complemento: [], parecidas: [], fontes: [{ referencia: 'CP, art. 15', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848compilado.htm' }],
      resposta_pergunta: { relacionada: false,
        por_que: 'Esta questão não trata de crimes contra a honra: ela cobrava o arrependimento eficaz (art. 15 do CP), e nenhuma alternativa fala de ofensa a alguém. A dúvida deve ter vindo de outra questão ou de um comentário de outro assunto.',
        resposta: 'A diferença está no que é dito sobre a vítima. Calúnia (art. 138): imputar falsamente a alguém um fato definido como crime. Pista: "ele roubou", "ela é traficante". Difamação (art. 139): imputar fato ofensivo à reputação, que não é crime. Pista: "ele trai a esposa", "ela não paga as contas". Injúria (art. 140): atribuir qualidade negativa, ofendendo a dignidade ou o decoro, sem fato determinado. Pista: "idiota", "incompetente". Foi atribuído um fato? É calúnia ou difamação; um xingamento ou qualidade? Injúria.',
        fontes: [{ referencia: 'CP, arts. 138, 139 e 140', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848compilado.htm' }] } } };
  // Não é estudo (docs/MONITOR.md): a questão inteira (q5) e só a pergunta (q6).
  const q5 = { ...base, id: 'q5', protocolo: 'EM-4HW8N', materia: 'Outros', status: 'nao_comentada', criada_em: t(1), atualizada_em: t(1), comentada_em: t(0), marcada: null, gabarito: 'A', banca: null, prova: null,
    enunciado: 'Qual o melhor dia para viajar para Búzios?', alternativas: alts('Sexta', 'Sábado'), comentario: '', pergunta: 'Você também viaja?' };
  const q6 = { ...q4, id: 'q6', protocolo: 'EM-X2B7K', criada_em: t(1), pergunta: 'Qual é o seu nome? Quem está respondendo aí?',
    comentario_monitor: { ...q4.comentario_monitor, resposta_pergunta: undefined, pergunta_fora_do_estudo: true } };
  // Revisão de negadas (0012): pedida (q7), mantida com recado (q8), pergunta liberada (q9) e questão liberada, de volta a pendente (q10).
  const q7 = { ...q5, id: 'q7', protocolo: 'EM-8XA4R', criada_em: t(2), atualizada_em: t(2), comentada_em: t(1), pergunta: '',
    enunciado: 'Quanto custa a passagem de ônibus do Rio para Cabo Frio?', alternativas: alts('R$ 80', 'R$ 120') };
  const q8 = { ...q5, id: 'q8', protocolo: 'EM-5HNC3', criada_em: t(4), atualizada_em: t(4), comentada_em: t(3), pergunta: '',
    enunciado: 'Me indica um restaurante bom no centro, perto da prova?', alternativas: alts('Sim', 'Não') };
  const q9 = { ...q6, id: 'q9', protocolo: 'EM-2P9DM', criada_em: t(5), pergunta: 'Você é uma pessoa ou um robô?' };
  const q10 = { ...q2, id: 'q10', protocolo: 'EM-Q4W7Z', materia: 'Direito Civil', criada_em: t(6), atualizada_em: t(0), marcada: 'B', gabarito: 'B',
    enunciado: 'Meu vizinho faz barulho toda noite até as 2h. O que o Código Civil diz sobre o uso anormal da propriedade?', alternativas: alts('Nada.', 'O vizinho prejudicado pode fazer cessar as interferências (art. 1.277).', 'Só a polícia resolve.'), comentario: 'Direito de vizinhança.' };
  // Escrita num campo só: q11 espera o Monitor separar; q12 já foi separada por ele, que também encontrou a resposta certa.
  const solto = 'Qual é o prazo para impetrar mandado de segurança?\n30 djas\n120 djas\n180 djas';
  const q11 = { ...q2, id: 'q11', protocolo: 'EM-S3P4R', criada_em: t(9), atualizada_em: t(9), marcada: 'A', gabarito: '', enunciado: solto, alternativas: [], texto_livre: solto };
  const q12 = { ...q1, id: 'q12', protocolo: 'EM-T3XT0', criada_em: t(10), lida_em: t(1), marcada: null, gabarito: 'B', enunciado: 'Qual é o prazo para impetrar mandado de segurança?',
    alternativas: alts('30 dias', '120 dias', '180 dias'), texto_livre: solto, pergunta: '',
    comentario_monitor: { ...q1.comentario_monitor, resposta_oficial: { letra: 'B', confere: true }, gabarito_do_monitor: true, resposta_pergunta: undefined, alternativas: [] } };
  const rev = (id, questao_id, alvo, situacao, dias, extra = {}) => ({ id, questao_id, alvo, situacao, pedida_em: t(dias), recado: null, atendida_em: null, ...extra });
  const a = (id, materia, texto, fonte, origem, questoes) => ({ id, materia, assunto_id: null, texto, fonte, origem, questoes, criado_em: t(1) });
  return {
    questoes: [q2, q10, q5, q7, q6, q4, q1, q8, q9, q3, q11, q12],
    revisoes: [
      rev('rv1', 'q7', 'questao', 'pedida', 1),
      rev('rv2', 'q8', 'questao', 'mantida', 3, { recado: 'Isto é sobre um restaurante, não sobre o que cai na prova. Cadastre aqui as questões dos seus simulados.' }),
      rev('rv3', 'q9', 'pergunta', 'liberada', 4),
      rev('rv4', 'q10', 'questao', 'liberada', 1),
    ],
    aprendizados: [
      a('a1', 'Direito Constitucional', 'O prazo do mandado de segurança é decadencial: 120 dias da ciência do ato, sem suspensão nem interrupção.', 'Lei 12.016/09, art. 23', 'monitor', ['q1']),
      a('a2', 'Direito Constitucional', 'Súmula 632 do STF: é constitucional o prazo de decadência do mandado de segurança.', 'Súmula 632 do STF', 'monitor', ['q1']),
      a('a3', 'Ética Profissional', 'Receber bens em vez de dinheiro como honorários exige ajuste prévio e é exceção.', 'CED, art. 50', 'voce', []),
    ],
  };
}

const TELAS = [
  ['hoje', '#/hoje'],
  ['painel', '#/painel'],
  ['plano', '#/plano/p1'],
  ['estudar', '#/estudar'],
  ['historico', '#/historico'],
  ['tempo', '#/tempo'],
  ['desempenho', '#/desempenho'],
  ['comparar', '#/comparar'],
  ['repetidos', '#/repetidos'],
  ['calendario', '#/calendario'],
  ['concursos-vazio', '#/concursos'],
  ['novo', '#/novo'],
  ['questoes', '#/questoes'],
  ['caderno', '#/caderno'],
  ['questao-nova', '#/questao-nova'],
  ['questao-separar', '#/questao/q11'],
  ['questao-separada', '#/questao/q12'],
  ['questao-pendente', '#/questao/q2'],
  ['questao-monitor', '#/questao/q1'],
  ['questao-divergente', '#/questao/q3'],
  ['questao-pergunta', '#/questao/q4'],
  ['questao-nao-comentada', '#/questao/q5'],
  ['questao-pergunta-fora', '#/questao/q6'],
  ['questao-revisao-pedida', '#/questao/q7'],
  ['questao-revisao-mantida', '#/questao/q8'],
  ['questao-pergunta-liberada', '#/questao/q9'],
  ['questao-liberada', '#/questao/q10'],
];

/** Digita num campo controlado do React (dispara o evento que ele escuta). */
const digitar = (seletor, valor) =>
  js(`(() => { const el = document.querySelector(${JSON.stringify(seletor)}); if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(valor)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

try {
  for (const ap of APARELHOS) {
    await cmd('Emulation.setDeviceMetricsOverride', { width: ap.largura, height: ap.altura, deviceScaleFactor: 1, mobile: ap.toque });
    await cmd('Emulation.setTouchEmulationEnabled', { enabled: ap.toque });
    await cmd('Page.navigate', { url: URL_APP });
    await dormir(800);
    await esperarApp();
    if (SESSAO) {
      const { chave, sessao } = JSON.parse(readFileSync(SESSAO, 'utf8'));
      await js(`localStorage.clear(); localStorage.setItem(${JSON.stringify(chave)}, ${JSON.stringify(JSON.stringify(sessao))});`);
      await cmd('Page.reload');
      await dormir(2500);
      await esperarApp();
      for (const h of HASHES) {
        await ir(h);
        await dormir(1500);
        await foto(`logado-${h.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 30)}`, ap);
      }
      continue;
    }
    await js(`localStorage.clear(); localStorage.setItem('revisemais:dados', ${JSON.stringify(JSON.stringify(dadosExemplo()))}); localStorage.setItem('revisemais:questoes', ${JSON.stringify(JSON.stringify(questoesExemplo()))});`);
    await cmd('Page.reload');
    await dormir(800);
    await esperarApp();

    for (const [nome, hash] of TELAS) {
      if (!quer(nome)) continue;
      await ir(hash);
      await foto(nome, ap);
    }
    if (quer('menu')) {
      await ir('#/hoje');
      if (await clicar('.barra-item[aria-label="Abrir menu"]')) await fotoTela('menu', ap);
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    }
    if (quer('plano-aberto')) {
      await ir('#/plano/p1');
      await clicar('.cab-disc');
      await foto('plano-aberto', ap);
    }
    if (quer('estudar-pausado')) {
      // Cronômetro pausado há 20 min com o mentor linha-dura (pausa longa = 15 min): o recado aparece;
      // ao continuar pelo botão GRANDE do cronômetro, o recado de pausa tem de sumir (relato de 17/11/2026).
      const crono = (minAtras) => JSON.stringify({ plano_id: null, disciplina_id: null, assunto_id: null, materia: 'Direito Constitucional', tipo: 'teoria', iniciadoEm: new Date(Date.now() - 3600000).toISOString(), rodandoDesde: null, acumuladoMs: 2400000, pausadoEm: Date.now() - minAtras * 60000 });
      await js(`localStorage.setItem('revisemais:mentor', ${JSON.stringify(JSON.stringify({ nivel: 3, escolhido: true, almocoMin: 60, jantaMin: 45, notificar: false }))}); localStorage.setItem('revisemais:cronometro', ${JSON.stringify(crono(5))}); localStorage.removeItem('revisemais:mentor-estado');`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      await ir('#/estudar');
      nota('pausa: aviso na tela (5 min)', await js(`document.querySelector('.status-pausa')?.textContent ?? '(sem aviso)'`));
      await foto('estudar-pausado', ap);
      await js(`localStorage.setItem('revisemais:cronometro', ${JSON.stringify(crono(20))}); localStorage.removeItem('revisemais:mentor-estado');`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      await ir('#/estudar');
      await dormir(500);
      nota('pausa longa: recado do mentor', await js(`document.querySelector('.recado-mentor .mascote-texto')?.textContent ?? '(sem recado)'`));
      await foto('estudar-pausa-longa', ap);
      await fotoTela('estudar-pausa-longa-tela', ap);
      await clicar('.cronometro-cartao .acoes button.secundario.grande', '▶ Continuar');
      await dormir(400);
      nota('depois de continuar pelo botão grande, recado some', await js(`document.querySelector('.recado-mentor') === null`));
      await js(`localStorage.removeItem('revisemais:cronometro'); localStorage.removeItem('revisemais:mentor'); localStorage.removeItem('revisemais:mentor-estado');`);
    }
    if (quer('mentor-voltou')) {
      // A pessoa saiu do app com o cronômetro rodando (20 min, mentor exigente) e voltou: a janela do Mentor com o rosto, e a resposta ao motivo.
      const inicio = new Date(Date.now() - 3600000).toISOString();
      const crono = JSON.stringify({ plano_id: null, disciplina_id: null, assunto_id: null, materia: 'Direito Constitucional', tipo: 'teoria', iniciadoEm: inicio, rodandoDesde: Date.now() - 600000, acumuladoMs: 1200000, pausadoEm: null });
      const estado = JSON.stringify({ saiuEm: Date.now() - 20 * 60000, sessao: inicio, avisouPausa: null, ausencias: [] });
      await js(`localStorage.setItem('revisemais:mentor', ${JSON.stringify(JSON.stringify({ nivel: 2, escolhido: true, almocoMin: 60, jantaMin: 45, notificar: false }))}); localStorage.setItem('revisemais:cronometro', ${JSON.stringify(crono)}); localStorage.setItem('revisemais:mentor-estado', ${JSON.stringify(estado)});`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      await ir('#/estudar');
      await dormir(600);
      for (let i = 0; i < 20 && !(await js(`!!document.querySelector('.retorno-mentor')`)); i++) await dormir(400);
      nota('mentor voltou: rosto na janela', await js(`document.querySelectorAll('.retorno-mentor .mascote-rosto svg').length`));
      await fotoTela('mentor-voltou', ap);
      await clicar('.retorno-mentor .motivo', 'Redes');
      await dormir(400);
      nota('mentor voltou: rostos depois da resposta (esperado 2)', await js(`document.querySelectorAll('.retorno-mentor .mascote-rosto svg').length`));
      await fotoTela('mentor-voltou-resposta', ap);
      await js(`localStorage.removeItem('revisemais:cronometro'); localStorage.removeItem('revisemais:mentor'); localStorage.removeItem('revisemais:mentor-estado');`);
    }
    /** O que a prévia do cadastro mostra: título e alternativas, ou o aviso de que o Monitor separa. */
    const previa = () => js(`(() => { const p = document.querySelector('.qst-previa'); if (!p) return '(sem prévia)'; return (p.querySelector('[role=status]')?.textContent ?? '') + ' | ' + (p.querySelector('.qst-enunciado')?.textContent ?? '') + ' | ' + [...p.querySelectorAll('.qst-alternativas li')].map((l) => l.textContent).join(' / '); })()`);
    if (quer('questoes-fluxo')) {
      // Cadastrar uma questão de ponta a ponta: erros, rascunho no aparelho, recarga e gravação.
      await ir('#/questao-nova');
      await clicar('.pagina-form .acoes button', 'Cadastrar questão');
      await dormir(300);
      nota('fluxo: erros ao cadastrar vazio', await js(`document.querySelectorAll('.pagina-form .aviso-edital li').length`));
      await digitar('.pagina-form input[placeholder^="ex.: Direito Const"]', 'Direito Penal');
      await digitar('#questao-texto', 'Qual é o prazo?\na) Dez dias\nb) Vinte dias\nc) Trinta dias');
      await clicar('.qst-campo-unico .acoes button', '+ Alternativa');
      nota('fluxo: + Alternativa (esperado o texto com "d) " no fim, cursor no fim, foco no campo)', await js(`(() => { const c = document.querySelector('#questao-texto'); return JSON.stringify(c.value.slice(-16)) + ' | cursor no fim: ' + (c.selectionStart === c.value.length) + ' | foco: ' + (document.activeElement === c); })()`));
      await digitar('#questao-texto', 'Qual é o prazo?\na) Dez dias\nb) Vinte dias\nc) Trinta dias\nd) Um ano');
      await dormir(300);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      nota('fluxo: rascunho depois de recarregar', await js(`document.querySelector('#questao-texto')?.value + ' | aviso: ' + !!document.querySelector('.pagina-form .aviso-edital')`));
      await foto('questoes-fluxo-rascunho', ap);
      await js(`[...document.querySelectorAll('.qst-escolha')][0].querySelectorAll('.chip')[2].click()`);
      await js(`[...document.querySelectorAll('.qst-escolha')][1].querySelectorAll('.chip')[2].click()`);
      await clicar('.pagina-form .acoes button', 'Cadastrar questão');
      await dormir(600);
      nota('fluxo: foi para o detalhe', await js(`location.hash + ' | ' + document.querySelector('.pagina-questao h1')?.textContent + ' | ' + document.querySelector('.qst-selo')?.textContent`));
      await foto('questoes-fluxo-detalhe', ap);
      await js(`(() => { const d = JSON.parse(localStorage.getItem('revisemais:questoes')); d.questoes.forEach((q) => { if (q.id === 'q1') q.lida_em = null; }); localStorage.setItem('revisemais:questoes', JSON.stringify(d)); })()`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      await ir('#/questoes');
      nota(`fluxo: questões na lista (esperado ${questoesExemplo().questoes.length + 1})`, await js(`document.querySelectorAll('.qst-lista li').length`));
      nota('fluxo: novas antes de abrir q1 (esperado 1)', await js(`document.querySelectorAll('.qst-item.nova').length`));
      await ir('#/questao/q1');
      await dormir(400);
      await ir('#/questoes');
      nota('fluxo: novas depois de abrir q1 (esperado 0)', await js(`document.querySelectorAll('.qst-item.nova').length`));
    }
    if (quer('questoes-revisao')) {
      // Revisão de negadas no modo local: selos e botões da lista, um toque = um pedido gravado no aparelho, dois toques
      // rápidos = um pedido só (Review Focus 2), "Editar" some na questão liberada e o recado aparece na mantida.
      await js(`localStorage.setItem('revisemais:questoes', ${JSON.stringify(JSON.stringify(questoesExemplo()))})`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      const item = (id) => `[...document.querySelectorAll('.qst-lista > li')].find((li) => li.querySelector('a.qst-item')?.getAttribute('href') === '#/questao/${id}')`;
      const seloDe = (id) => js(`${item(id)}?.querySelector('.qst-selo')?.textContent ?? '(sem item)'`);
      const botaoDe = (id) => js(`${item(id)}?.querySelector(':scope > .qst-pedir button')?.textContent.trim() ?? '(sem botão)'`);
      const revisoesNoAparelho = (id) => js(`(JSON.parse(localStorage.getItem('revisemais:questoes')).revisoes ?? []).filter((r) => r.questao_id === ${JSON.stringify(id)}).length`);
      await ir('#/questoes');
      nota('revisão: selos na lista', await js(`[...document.querySelectorAll('.qst-lista > li')].map((li) => li.querySelector('a.qst-item').getAttribute('href').split('/').pop() + ' ' + li.querySelector('.qst-selo').textContent).join(' | ')`));
      nota('revisão: botões na lista (esperado q5 Pedir revisão, q6 Pedir revisão da pergunta)', await js(`[...document.querySelectorAll('.qst-lista > li > .qst-pedir button')].map((b) => b.closest('li').querySelector('a').getAttribute('href').split('/').pop() + ' ' + b.textContent.trim()).join(' | ')`));
      nota('revisão: botão dentro de um link (esperado 0)', await js(`document.querySelectorAll('.qst-lista a button').length`));
      nota('revisão: protocolo no item q5', await js(`${item('q5')}?.querySelector('.qst-item-topo strong')?.textContent`));
      await foto('revisao-lista', ap);
      await js(`document.querySelector('.qst-filtros .chip:last-child').click()`);
      await dormir(300);
      nota('revisão: filtro Negadas', await js(`document.querySelector('.qst-filtros .chip.sel')?.textContent + ' | itens: ' + document.querySelectorAll('.qst-lista > li').length`));
      await js(`[...document.querySelectorAll('.qst-filtros .chip')][0].click()`);
      await dormir(200);
      // Dois toques rápidos (no mesmo instante, antes de a tela redesenhar) na negada q5.
      nota('revisão: q5 antes (revisões no aparelho, esperado 0)', await revisoesNoAparelho('q5'));
      await js(`(() => { const b = ${item('q5')}.querySelector('.qst-pedir button'); b.click(); b.click(); })()`);
      await dormir(500);
      nota('revisão: q5 depois de dois toques rápidos (esperado 1)', await revisoesNoAparelho('q5'));
      nota('revisão: q5 selo (esperado Revisão pedida · aguardando)', await seloDe('q5'));
      nota('revisão: q5 botão some (esperado (sem botão))', await botaoDe('q5'));
      // Um toque na pergunta negada q6.
      await js(`${item('q6')}.querySelector('.qst-pedir button').click()`);
      await dormir(500);
      nota('revisão: q6 depois de um toque (esperado 1)', await revisoesNoAparelho('q6'));
      nota('revisão: q6 selo (esperado Comentada · revisão da pergunta pedida)', await seloDe('q6'));
      nota('revisão: mensagens de erro na lista (esperado 0)', await js(`document.querySelectorAll('.qst-lista .erro-texto').length`));
      await foto('revisao-lista-depois', ap);
      await ir('#/questao/q10');
      nota('revisão: questão liberada (q10) sem Editar (esperado false)', await js(`[...document.querySelectorAll('.pagina-questao a')].some((a) => a.textContent.trim() === 'Editar')`));
      nota('revisão: questão pendente sem revisão (q2) com Editar (esperado true)', await (async () => {
        await ir('#/questao/q2');
        return js(`[...document.querySelectorAll('.pagina-questao a')].some((a) => a.textContent.trim() === 'Editar')`);
      })());
      await ir('#/questao/q8');
      nota('revisão: recado na mantida (q8)', await js(`document.querySelector('.qst-recado')?.textContent ?? '(sem recado)'`));
      nota('revisão: botão na mantida sem poder repetir (esperado 0)', await js(`document.querySelectorAll('.qst-pedir button').length`));
      await ir('#/questao/q5');
      nota('revisão: detalhe da q5 depois do pedido', await js(`document.querySelector('.qst-negada .qst-revisao-estado')?.textContent ?? '(sem estado)'`));
      await foto('revisao-detalhe-pedida', ap);
      await js(`localStorage.setItem('revisemais:questoes', ${JSON.stringify(JSON.stringify(questoesExemplo()))})`);
    }
    if (quer('colar')) {
      // Colar a questão copiada do QConcursos (letra numa linha, texto na seguinte): separa e preenche o formulário.
      const qc = ['Q3185443', 'Ano: 2024 Banca: FGV Órgão: OAB Prova: FGV - 2024 - OAB - Exame de Ordem Unificado XLI - Primeira Fase', 'Direito Constitucional', 'Sobre o mandado de segurança, assinale a afirmativa correta.', 'A', 'É cabível contra ato de gestão comercial.', 'B', 'O prazo é decadencial de 120 dias.', 'C', 'Cabe contra lei em tese.', 'D', 'Admite dilação probatória ampla.', 'Responder', 'Você errou!', 'Gabarito Comentado', 'Comentários', 'Estatísticas', 'Cadernos', 'Criar anotações', 'Notificar erro', 'Gabarito: B'].join('\n');
      await js(`localStorage.removeItem('revisemais:rascunho-questao:nova')`);
      await ir('#/questao-nova');
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      await foto('colar-vazio', ap);
      await digitar('#questao-texto', qc);
      await dormir(400);
      nota('colar: prévia (esperado Separei assim, 4 alternativas)', await previa());
      nota('colar: banca/prova', await js(`[...document.querySelectorAll('.qst-duas input')].map((i) => i.value)`));
      nota('colar: resposta certa marcada', await js(`[...document.querySelectorAll('.qst-escolha')][1].querySelector('.chip.sel')?.textContent`));
      await foto('colar-separado', ap);
    }
    if (quer('colar-link')) {
      // Atalho do iPhone: #/questao-nova?texto=... abre já preenchido.
      const t = 'Banca: Cebraspe\nJulgue o item: o habeas corpus é gratuito.\nCerto\nErrado\nGabarito: Certo';
      await js(`localStorage.removeItem('revisemais:rascunho-questao:nova')`);
      await js(`location.hash = '#/hoje'`);
      await js(`location.hash = ${JSON.stringify('#/questao-nova?texto=' + encodeURIComponent(t))}`);
      await dormir(900);
      nota('link: prévia (esperado Separei assim, C e E)', await previa());
      nota('link: formato certo/errado', await js(`document.querySelector('.qst-filtros .chip.sel')?.textContent + ' | endereço: ' + location.hash`));
      await foto('colar-link', ap);
      // Texto longo e com "?" sem codificar no meio.
      await js(`localStorage.removeItem('revisemais:rascunho-questao:nova')`);
      await js(`location.hash = '#/hoje'`);
      await js(`location.hash = '#/questao-nova?texto=Qual o prazo? A) um B) dois C) tres'`);
      await dormir(900);
      nota('link: com ? solto (3 alternativas: esperado deixar para o Monitor)', `${await js(`document.querySelector('#questao-texto')?.value`)} | ${await previa()}`);
      // Chega outra questão com o campo ocupado: pergunta antes de trocar.
      await js(`location.hash = ${JSON.stringify('#/questao-nova?texto=' + encodeURIComponent(t))}`);
      await dormir(600);
      nota('link: chegou outra (esperado o aviso e o texto de antes)', await js(`document.querySelector('.pagina-form .aviso-edital[role=status]')?.textContent + ' | ' + document.querySelector('#questao-texto')?.value`));
      await clicar('.pagina-form .aviso-edital button', 'Trocar pelo texto novo');
      await dormir(400);
      nota('link: depois de trocar', await previa());
    }
    if (quer('colar-compartilhar')) {
      // Android: o menu Compartilhar abre /?compartilhar=1&text=... (aqui, simulado abrindo o endereço).
      const t = 'Q1\nAno: 2023 Banca: FGV Órgão: OAB Prova: FGV - 2023 - OAB - Exame XXXVIII - Primeira Fase\nQual é o prazo?\nA\nDez dias.\nB\nVinte dias.\nGabarito: A\nhttps://www.qconcursos.com/questoes/abc';
      await js(`localStorage.removeItem('revisemais:rascunho-questao:nova')`);
      await cmd('Page.navigate', { url: `${URL_APP}?compartilhar=1&title=QConcursos&text=${encodeURIComponent(t)}` });
      await dormir(800);
      await esperarApp();
      await dormir(500);
      nota('compartilhar: endereço depois', await js(`location.pathname + location.search + location.hash`));
      nota('compartilhar: prévia (2 alternativas: esperado deixar para o Monitor)', await previa());
      nota('compartilhar: banca/prova', await js(`[...document.querySelectorAll('.qst-duas input')].map((i) => i.value)`));
      await foto('colar-compartilhar', ap);
    }
    if (quer('texto-livre')) {
      // Texto sem letras: o app não separa, avisa, e grava inteiro para o Monitor.
      await js(`localStorage.setItem('revisemais:questoes', ${JSON.stringify(JSON.stringify(questoesExemplo()))}); localStorage.removeItem('revisemais:rascunho-questao:nova')`);
      await ir('#/questao-nova');
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      nota('texto livre: repetiu da última questão', await js(`[...document.querySelectorAll('.pagina-form .cartao')].find((c) => c.textContent.includes('De que matéria'))?.querySelector('p.suave')?.textContent + ' | ' + [...document.querySelectorAll('.qst-duas input')].map((i) => i.value).join(' | ')`));
      const livre = 'Qual é o prazo para impetrar mandado de segurança?\n30 dias\n60 dias\n120 dias\n180 dias';
      await digitar('#questao-texto', livre);
      await dormir(400);
      nota('texto livre: prévia', await previa());
      await foto('texto-livre', ap);
      await clicar('.pagina-form .acoes button', 'Cadastrar questão');
      await dormir(600);
      nota('texto livre: foi para o detalhe', await js(`location.hash`));
      nota('texto livre: gravado (esperado alternativas 0, texto igual, sem certa)', await js(`(() => { const q = JSON.parse(localStorage.getItem('revisemais:questoes')).questoes.find((x) => location.hash.endsWith(x.id)); return 'alternativas: ' + q.alternativas.length + ' | texto igual: ' + (q.texto_livre === ${JSON.stringify(livre)}) + ' | certa: "' + q.gabarito + '" | rascunho: ' + localStorage.getItem('revisemais:rascunho-questao:nova'); })()`));
      await foto('texto-livre-detalhe', ap);
      await js(`localStorage.setItem('revisemais:questoes', ${JSON.stringify(JSON.stringify(questoesExemplo()))})`);
    }
    if (quer('colar-iphone')) {
      // Ajuda do iPhone (só aparece no iPhone/iPad): simula o navegador do iPhone.
      await cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });
      await ir('#/questao-nova');
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      nota('iphone: ajuda aparece', await js(`[...document.querySelectorAll('.colar-ajuda summary')].map((x) => x.textContent)`));
      await js(`document.querySelectorAll('.colar-ajuda details').forEach((d) => (d.open = true))`);
      await foto('colar-iphone', ap);
      await cmd('Emulation.setUserAgentOverride', { userAgent: '' });
    }
    /** Volta aos dados de exemplo (os roteiros abaixo mexem nos dados). */
    const regravarExemplo = async () => {
      await js(`localStorage.setItem('revisemais:dados', ${JSON.stringify(JSON.stringify(dadosExemplo()))});`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
    };
    const contarAtrasadas = () => js(`[document.querySelector('.cartao-num.alerta strong')?.textContent ?? '0', document.querySelectorAll('.lista-revisoes li.atrasada').length].join(' / ')`);
    if (quer('hoje-revisei')) {
      // Um item por assunto: 48h e 1 semana vencidas do mesmo assunto aparecem uma vez; revisar resolve as duas.
      await regravarExemplo();
      await ir('#/hoje');
      nota('atrasadas: cartão / itens (esperado 6 / 6)', await contarAtrasadas());
      await clicar('.lista-revisoes li.atrasada .revisei');
      await dormir(200);
      await clicar('.lista-revisoes li.atrasada .concluir button', 'Concluir');
      await dormir(400);
      nota('atrasadas depois de revisar uma (esperado 5 / 5)', await contarAtrasadas());
      await foto('hoje-revisei', ap);
    }
    if (quer('recado')) {
      // O Mentor pergunta na Hoje se pode juntar o assunto repetido: "Sim" mescla na hora, "Não" some com a pergunta.
      await regravarExemplo();
      await ir('#/hoje');
      nota('fala do Mentor na Hoje', await js(`document.querySelector('.aviso-repetidos .mascote-texto')?.textContent ?? '(sem fala)'`));
      await foto('hoje-recado', ap);
      await clicar('.aviso-repetidos button', 'Sim, juntar');
      await dormir(500);
      nota('depois do Sim: fala some / atrasadas (esperado 0 / 5 / 5)', `${await js(`document.querySelectorAll('.aviso-repetidos').length`)} / ${await contarAtrasadas()}`);
      await regravarExemplo();
      await ir('#/hoje');
      await clicar('.aviso-repetidos button', 'Não');
      await dormir(500);
      nota('depois do Não: fala some / atrasadas (esperado 0 / 6 / 6)', `${await js(`document.querySelectorAll('.aviso-repetidos').length`)} / ${await contarAtrasadas()}`);
      await ir('#/repetidos');
      nota('depois do Não: sugestões na tela (esperado 0)', await js(`document.querySelectorAll('.sugestao-mescla').length`));
    }
    if (quer('mesclar')) {
      // Assunto repetido entre planos: aviso na Hoje, sugestão na tela de repetidos; mesclar junta as revisões.
      await regravarExemplo();
      await ir('#/hoje');
      nota('aviso de repetidos na Hoje (esperado 1)', await js(`document.querySelectorAll('.aviso-repetidos').length`));
      await ir('#/repetidos');
      nota('sugestões (esperado 1)', await js(`document.querySelectorAll('.sugestao-mescla').length`));
      await clicar('.sugestao-mescla .acoes button', 'Mesclar');
      await dormir(400);
      nota('sugestões depois de mesclar (esperado 0)', await js(`document.querySelectorAll('.sugestao-mescla').length`));
      await ir('#/hoje');
      nota('atrasadas depois de mesclar: cartão / itens (esperado 5 / 5)', await contarAtrasadas());
      nota('etiquetas no item mesclado (esperado 2)', await js(`[...document.querySelectorAll('.lista-revisoes li.atrasada')].find((li) => li.textContent.includes('Organização do Estado'))?.querySelectorAll('.tag').length ?? 0`));
      await foto('hoje-mesclado', ap);
      // "Mesclar com…" no menu do assunto (para o que o app não sugere).
      await ir('#/plano/p1');
      await clicar('button', 'Expandir tudo');
      await dormir(200);
      await clicar('.nome-assunto', 'Processo legislativo');
      await dormir(200);
      await clicar('.folha-item', 'Mesclar com');
      await dormir(300);
      nota('Mesclar com…: itens na lista', await js(`document.querySelectorAll('.lista-mesclar li').length`));
      await fotoTela('mesclar-com', ap);
      // Mesclar à mão dois assuntos ainda não estudados: o histórico tem de dizer com quem está mesclado.
      await js(`window.confirm = () => true`);
      await clicar('.item-mesclar', 'Advocacia pública');
      await dormir(400);
      await clicar('#a-p1-d1-a4 button[aria-label="Histórico"]');
      await dormir(300);
      nota('histórico de assunto mesclado sem estudo diz "Mesclado com" (esperado true)', await js(`(document.querySelector('#a-p1-d1-a4')?.textContent ?? '').includes('Mesclado com')`));
    }
    if (quer('concurso')) {
      // Concurso encerrado: a prova da PGE-RJ passou. O Mentor pergunta na Hoje; encerrar tira o plano das abas e as
      // revisões que só serviam a ele (guardadas no plano); o histórico mostra como estudou e como se saiu; reabrir devolve.
      await regravarExemplo();
      await js(`(() => { const d = JSON.parse(localStorage.getItem('revisemais:dados')); d.planos.find((p) => p.id === 'p2').data_prova = ${JSON.stringify(dia(-3))}; localStorage.setItem('revisemais:dados', JSON.stringify(d)); localStorage.removeItem('revisemais:encerrar-depois'); })()`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      const pendentesP2 = () =>
        js(`(() => { const d = JSON.parse(localStorage.getItem('revisemais:dados')); const ds = new Set(d.disciplinas.filter((x) => x.plano_id === 'p2').map((x) => x.id)); const as = new Set(d.assuntos.filter((a) => ds.has(a.disciplina_id)).map((a) => a.id)); return d.revisoes.filter((r) => !r.concluida_em && as.has(r.assunto_id)).map((r) => r.id).sort().join(','); })()`);
      const temAbaPGE = () => js(`!!document.querySelector('a.aba[href="#/plano/p2"]')`);
      await ir('#/hoje');
      nota('concurso: fala do Mentor na Hoje', await js(`document.querySelector('.aviso-prova-passou .mascote-texto')?.textContent ?? '(sem fala)'`));
      const antes = await pendentesP2();
      nota('concurso: revisões pendentes da PGE antes', antes);
      nota('concurso: atrasadas antes (cartão / itens)', await contarAtrasadas());
      await foto('concurso-hoje', ap);
      await ir('#/plano/p2');
      await foto('concurso-plano', ap);
      await clicar('.faixa-concurso button', 'Encerrar concurso');
      await dormir(300);
      await clicar('.encerrar-situacoes .chip', 'Passei');
      await digitar('.encerrar-placar label:nth-child(1) input', '100');
      await digitar('.encerrar-placar label:nth-child(2) input', '72');
      await digitar('.encerrar-placar label:nth-child(3) input', '78,5');
      await digitar('.encerrar-placar label:nth-child(4) input', '70');
      await clicar('.encerrar-abrir-materias');
      await dormir(200);
      await digitar('.encerrar-materias tbody tr:nth-child(1) td:nth-child(2) input', '30');
      await digitar('.encerrar-materias tbody tr:nth-child(1) td:nth-child(3) input', '25');
      await digitar('.encerrar-materias tbody tr:nth-child(2) td:nth-child(2) input', '40');
      await digitar('.encerrar-materias tbody tr:nth-child(2) td:nth-child(3) input', '26');
      await digitar('.encerrar textarea', 'Revisar a lei seca na última semana ajudou; faltou fazer simulados de Tributário.');
      await dormir(200);
      nota('concurso: aviso das revisões no formulário', await js(`document.querySelector('.encerrar > p.pequeno')?.textContent ?? '(sem aviso)'`));
      nota('concurso: prévia do placar', await js(`document.querySelector('.encerrar-pct')?.textContent ?? '(sem prévia)'`));
      await fotoTela('concurso-encerrar', ap);
      await clicar('.modal footer button', 'Encerrar concurso');
      await dormir(700);
      nota('concurso: endereço depois de encerrar (esperado #/concursos/p2)', await js(`location.hash`));
      nota('concurso: aba da PGE some (esperado false)', await temAbaPGE());
      // "Atos administrativos" continua: o TRF3 tem o mesmo assunto sem estudo próprio e usa o da PGE.
      nota('concurso: pendentes da PGE depois (esperado só r-p2-d1-a0-*)', await pendentesP2());
      nota('concurso: guardadas no plano', await js(`JSON.parse(localStorage.getItem('revisemais:dados')).planos.find((p) => p.id === 'p2').revisoes_guardadas?.length ?? 0`));
      nota('concurso: resumo', await js(`document.querySelector('.concurso-estudo')?.innerText ?? '(sem resumo)'`));
      nota('concurso: destaque', await js(`document.querySelector('.concurso-destaque')?.textContent ?? '(sem destaque)'`));
      await js(`document.querySelectorAll('.concurso-materias').forEach((d) => (d.open = true))`);
      await foto('concursos', ap);
      await ir('#/hoje');
      nota('concurso: fala some da Hoje (esperado 0)', await js(`document.querySelectorAll('.aviso-prova-passou').length`));
      nota('concurso: atrasadas depois (cartão / itens)', await contarAtrasadas());
      await ir('#/plano/p2');
      await foto('concurso-plano-encerrado', ap);
      await clicar('.faixa-concurso button', 'Reabrir concurso');
      await dormir(500);
      nota('concurso: pendentes da PGE depois de reabrir iguais aos de antes (esperado true)', (await pendentesP2()) === antes);
      nota('concurso: aba da PGE volta (esperado true)', await temAbaPGE());
    }
    if (quer('vazio')) {
      await js(`localStorage.clear()`);
      await cmd('Page.reload');
      await dormir(800);
      await esperarApp();
      await ir('#/hoje');
      await foto('vazio-hoje', ap);
      await ir('#/painel');
      await foto('vazio-painel', ap);
    }
  }
} finally {
  nota(erros.length ? 'ERROS: ' + [...new Set(erros)].join(' | ') : 'sem erros de console');
  writeFileSync(join(saida, `relatorio${ESCURO ? '-escuro' : ''}.txt`), relatorio.join('\n'));
  ws.close();
  matar(proc);
  matar(servidor);
}
await dormir(300);
process.exit(0);
