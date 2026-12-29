import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { PreviaQuestao } from '../components/PreviaQuestao';
import { href, ir } from '../lib/rota';
import { useDados } from '../lib/store';
import { LETRAS, NOME_MONITOR, NOME_MONITOR_CAP, type Formato } from '../lib/questoes';
import { salvarQuestao, useQuestoes } from '../lib/questoesStore';
import { LIMITE_ATALHO, LIMITE_COLADA } from '../lib/colarQuestao';
import { herdarDaUltima, interpretar, lerRascunhoGuardado, montarQuestao, rascunhoDe, rascunhoVazio, SEM_RESPOSTA, valeGuardar, validarRascunho, type Rascunho } from '../lib/rascunhoQuestao';
import { porAlternativa } from '../lib/textoLivre';
import { BarraCronometro } from './Estudar';

const chaveRascunho = (id?: string) => `revisemais:rascunho-questao:${id ?? 'nova'}`;
function lerRascunho(id: string | undefined, inicial: Rascunho | null): Rascunho | null {
  try {
    const r = lerRascunhoGuardado(JSON.parse(localStorage.getItem(chaveRascunho(id)) ?? 'null'));
    return r && valeGuardar(r, inicial) ? r : null;
  } catch {
    return null;
  }
}
const guardarRascunho = (id: string | undefined, r: Rascunho) => {
  try {
    localStorage.setItem(chaveRascunho(id), JSON.stringify(r));
  } catch {
    /* sem espaço: o formulário continua funcionando, só não guarda */
  }
};
const apagarRascunho = (id?: string) => {
  try {
    localStorage.removeItem(chaveRascunho(id));
  } catch {
    /* nada */
  }
};

/** `id` presente = editando uma questão pendente. */
export function QuestaoForm({ id, texto }: { id?: string; texto?: string }) {
  const { questoes, carregando } = useQuestoes();
  const existente = id ? questoes.find((q) => q.id === id) : undefined;
  if (id && carregando && !existente) return <div className="carregando">Carregando…</div>;
  if (id && !existente)
    return (
      <div className="vazio">
        <h1>Questão não encontrada</h1>
        <a className="botao" href={href({ tela: 'questoes' })}>
          Voltar
        </a>
      </div>
    );
  if (existente && existente.status !== 'pendente')
    return (
      <div className="vazio">
        <h1>Esta questão já foi comentada</h1>
        <p>Depois que {NOME_MONITOR} comenta, a questão não pode mais ser editada.</p>
        <a className="botao" href={href({ tela: 'questao', id: existente.id })}>
          Ver a questão
        </a>
      </div>
    );
  return <Formulario key={id ?? 'nova'} id={id} inicial={existente ? rascunhoDe(existente) : null} texto={texto} />;
}

function Formulario({ id, inicial, texto }: { id?: string; inicial: Rascunho | null; texto?: string }) {
  const { dados } = useDados();
  const { questoes, carregando } = useQuestoes();
  // O rascunho do aparelho vale mais que a questão gravada: é o que a pessoa estava digitando.
  const recuperado = useRef(lerRascunho(id, inicial));
  const [r, setR] = useState<Rascunho>(() => recuperado.current ?? inicial ?? rascunhoVazio());
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroGravar, setErroGravar] = useState<string | null>(null);
  const [avisoRascunho, setAvisoRascunho] = useState(!!recuperado.current);
  /** Questão que chegou pelo Compartilhar com o campo ocupado: a pessoa decide se troca. */
  const [chegou, setChegou] = useState('');
  const textoTratado = useRef('');
  const campo = useRef<HTMLTextAreaElement>(null);
  const focou = useRef(false);

  // Rascunho guardado no aparelho a cada digitação.
  useEffect(() => {
    if (valeGuardar(r, inicial)) guardarRascunho(id, r);
    else apagarRascunho(id);
  }, [id, r, inicial]);

  // Questão nova repete plano, matéria, banca e prova da última, quando as questões chegam.
  const herdar = (x: Rascunho) => (id ? x : herdarDaUltima(x, questoes, dados.planos, dados.disciplinas));
  const herdou = useRef(false);
  useEffect(() => {
    if (id || carregando || herdou.current || !questoes.length) return;
    herdou.current = true;
    setR(herdar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, carregando, questoes]);

  /** Outra questão no campo: o que era da anterior (respostas, formato, "deixe para o Monitor") não vale para ela. */
  const trocarTexto = (t: string) => {
    setR((x) => ({ ...x, texto: t, formato: '', marcada: '', gabarito: '', deixarParaOMonitor: false }));
    setChegou('');
  };

  // Questão que chegou pelo Compartilhar (Android) ou pelo Atalho (iPhone): vem em `texto`.
  useEffect(() => {
    if (id || !texto || textoTratado.current === texto) return;
    textoTratado.current = texto;
    const t = texto.slice(0, LIMITE_COLADA);
    if (!r.texto.trim()) trocarTexto(t);
    else if (r.texto.trim() !== t.trim()) setChegou(t);
    // Tira o texto do endereço: recarregar a página não repete e o endereço não fica enorme.
    history.replaceState(null, '', `${location.pathname}${location.search}#/questao-nova`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, texto]);

  // Ler o texto inteiro a cada tecla pode pesar: a prévia vem logo atrás da digitação.
  const lento = useDeferredValue(r);
  const i = useMemo(() => interpretar(lento), [lento]);
  // Depois que ela mexe, os campos mostram o que ela digita; antes, o que veio do texto ou da última questão.
  const d = r.mexeuNosDados ? r : i;
  const repetiu = !id && !r.mexeuNosDados && (['materia', 'banca', 'prova'] as const).some((k) => r[k] && i[k] === r[k]);

  // Concurso encerrado não aparece para escolher (só se já for o da questão).
  const planos = useMemo(
    () => dados.planos.filter((p) => !p.encerrado_em || p.id === d.planoId).sort((a, b) => a.ordem - b.ordem),
    [dados.planos, d.planoId],
  );
  const disciplinas = useMemo(() => dados.disciplinas.filter((x) => x.plano_id === d.planoId).sort((a, b) => a.ordem - b.ordem), [dados.disciplinas, d.planoId]);
  const assuntos = useMemo(() => dados.assuntos.filter((a) => a.disciplina_id === d.disciplinaId).sort((a, b) => a.ordem - b.ordem), [dados.assuntos, d.disciplinaId]);

  const mudar = (p: Partial<Rascunho>) => setR((x) => ({ ...x, ...p }));
  /** Mexeu em plano, matéria, banca ou prova: grava o que está na tela, e o texto não troca mais nada. */
  const mudarDados = (p: Partial<Rascunho>) =>
    setR((x) => {
      const { planoId, disciplinaId, assuntoId, materia, banca, prova } = interpretar(x);
      return { ...x, planoId, disciplinaId, assuntoId, materia, banca, prova, ...p, mexeuNosDados: true };
    });
  const mudarFormato = (formato: Formato) => {
    if (formato !== i.formato || formato !== r.formato) mudar({ formato, ...(formato !== i.formato ? { marcada: '', gabarito: '' } : {}) });
  };
  const erros = tentou ? validarRascunho(lento) : [];
  const letrasMostradas = i.separada ? i.alternativas.map((a) => a.letra) : [...LETRAS];
  const nomeDaLetra = (l: string) => (i.formato === 'certo_errado' ? (l === 'C' ? 'Certo' : 'Errado') : l);

  const maisAlternativa = () => {
    const el = campo.current;
    if (!el) return;
    // Quem ainda não tocou no campo não escolheu lugar: vai para o fim do texto.
    const novo = porAlternativa(r.texto, focou.current ? el.selectionStart : r.texto.length);
    el.focus();
    if (!novo) return;
    flushSync(() => mudar({ texto: novo.texto }));
    el.setSelectionRange(novo.cursor, novo.cursor);
  };

  const salvar = async () => {
    setTentou(true);
    const dadosQ = montarQuestao(r);
    if (!dadosQ) return;
    setSalvando(true);
    setErroGravar(null);
    try {
      const novoId = await salvarQuestao(id ?? null, dadosQ);
      apagarRascunho(id);
      ir({ tela: 'questao', id: novoId });
    } catch (e) {
      setErroGravar(e instanceof Error && e.message ? e.message : 'Não consegui salvar. Tente de novo.');
      setSalvando(false);
    }
  };

  const descartar = () => {
    apagarRascunho(id);
    setR(inicial ?? herdar(rascunhoVazio()));
    setAvisoRascunho(false);
  };

  return (
    <div className="pagina-questoes pagina-form">
      <BarraCronometro naPagina />
      <p>
        <a href={id ? href({ tela: 'questao', id }) : href({ tela: 'questoes' })}>← Voltar</a>
      </p>
      <h1>{id ? 'Editar questão' : 'Cadastrar questão'}</h1>
      <p className="suave">
        Copie a questão como estava na prova e conte o que você estudou sobre ela. {NOME_MONITOR_CAP} confere a resposta e comenta depois. Enquanto não comentar, você pode editar.
      </p>
      {avisoRascunho && (
        <p className="aviso-edital">
          Recuperei o que você estava escrevendo. <button className="link" onClick={descartar}>Descartar e começar de novo</button>
        </p>
      )}
      {chegou && (
        <p className="aviso-edital" role="status">
          Chegou outra questão pelo Compartilhar.{' '}
          <button type="button" className="link" onClick={() => trocarTexto(chegou)}>
            Trocar pelo texto novo
          </button>
        </p>
      )}

      <section className="cartao qst-campo-unico">
        <h2>A questão</h2>
        <label htmlFor="questao-texto">Escreva ou cole a questão do seu jeito</label>
        <textarea
          id="questao-texto"
          ref={campo}
          rows={10}
          maxLength={LIMITE_COLADA}
          value={r.texto}
          onFocus={() => (focou.current = true)}
          onChange={(e) => mudar({ texto: e.target.value, ...(e.target.value.trim() ? {} : { deixarParaOMonitor: false }) })}
          placeholder={'Qual é o prazo para...\na) 5 dias\nb) 15 dias\nmarquei a, certa b'}
        />
        {r.texto.length >= LIMITE_COLADA && <p className="erro-texto">O texto chegou ao tamanho máximo. Confira o final.</p>}
        <div className="acoes">
          {/* Sem tirar o foco do campo: no celular o teclado fecharia. */}
          <button type="button" className="secundario pequeno" onMouseDown={(e) => e.preventDefault()} onClick={maisAlternativa}>
            + Alternativa
          </button>
        </div>
        <PreviaQuestao i={i} r={lento} aoMudar={mudar} />
        <AjudaColar />
      </section>

      <section className="cartao">
        <h2>De que matéria é?</h2>
        {repetiu && <p className="suave">Repeti da sua última questão. Confira.</p>}
        {planos.length > 0 && (
          <label>
            Plano de estudo (opcional)
            <select value={d.planoId} onChange={(e) => mudarDados({ planoId: e.target.value, disciplinaId: '', assuntoId: '' })}>
              <option value="">Nenhum: vou escrever a matéria</option>
              {planos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        {d.planoId ? (
          <>
            <label>
              Matéria
              <select
                value={d.disciplinaId}
                onChange={(e) => mudarDados({ disciplinaId: e.target.value, assuntoId: '', materia: disciplinas.find((x) => x.id === e.target.value)?.nome ?? '' })}
              >
                <option value="">Escolha a matéria</option>
                {disciplinas.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nome}
                  </option>
                ))}
              </select>
            </label>
            {d.disciplinaId && assuntos.length > 0 && (
              <label>
                Assunto (opcional)
                <select value={d.assuntoId} onChange={(e) => mudarDados({ assuntoId: e.target.value })}>
                  <option value="">Sem assunto específico</option>
                  {assuntos.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.codigo ? `${a.codigo} ` : ''}
                      {a.nome.length > 90 ? `${a.nome.slice(0, 90)}…` : a.nome}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : (
          <label>
            Matéria
            <input value={d.materia} onChange={(e) => mudarDados({ materia: e.target.value })} placeholder="ex.: Direito Constitucional" />
          </label>
        )}
        <div className="qst-duas">
          <label>
            Banca (opcional)
            <input value={d.banca} onChange={(e) => mudarDados({ banca: e.target.value })} placeholder="ex.: FGV" />
          </label>
          <label>
            Prova (opcional)
            <input value={d.prova} onChange={(e) => mudarDados({ prova: e.target.value })} placeholder="ex.: 41º Exame de Ordem" />
          </label>
        </div>
      </section>

      <section className="cartao">
        <h2>Respostas</h2>
        <div className="qst-filtros" role="group" aria-label="Formato">
          {(['multipla', 'certo_errado'] as const).map((f) => (
            <button key={f} type="button" className={`chip ${i.formato === f ? 'sel' : ''}`} aria-pressed={i.formato === f} onClick={() => mudarFormato(f)}>
              {f === 'multipla' ? 'Múltipla escolha' : 'Certo ou Errado'}
            </button>
          ))}
        </div>
        <fieldset className="qst-escolha">
          <legend>O que você marcou (opcional)</legend>
          <div className="qst-filtros">
            <button type="button" className={`chip ${i.marcada === '' ? 'sel' : ''}`} aria-pressed={i.marcada === ''} onClick={() => mudar({ marcada: SEM_RESPOSTA })}>
              Não lembro
            </button>
            {letrasMostradas.map((l) => (
              <button type="button" key={l} className={`chip ${i.marcada === l ? 'sel' : ''}`} aria-pressed={i.marcada === l} onClick={() => mudar({ marcada: l })}>
                {nomeDaLetra(l)}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="qst-escolha">
          <legend>Qual é a resposta certa (opcional)</legend>
          <div className="qst-filtros">
            <button type="button" className={`chip ${i.gabarito === '' ? 'sel' : ''}`} aria-pressed={i.gabarito === ''} onClick={() => mudar({ gabarito: SEM_RESPOSTA })}>
              Não sei
            </button>
            {letrasMostradas.map((l) => (
              <button type="button" key={l} className={`chip ${i.gabarito === l ? 'sel' : ''}`} aria-pressed={i.gabarito === l} onClick={() => mudar({ gabarito: l })}>
                {nomeDaLetra(l)}
              </button>
            ))}
          </div>
          <p className="suave pequeno">Se você não disser, {NOME_MONITOR} descobre.</p>
        </fieldset>
      </section>

      <section className="cartao">
        <h2>O que você estudou e aprendeu com ela</h2>
        <label>
          Escreva com as suas palavras (pode ser bagunçado)
          <textarea
            rows={6}
            value={r.comentario}
            onChange={(e) => mudar({ comentario: e.target.value })}
            placeholder="Por que errou ou acertou, o que foi estudar depois, que regra ou prazo ficou. Quanto mais você escrever, melhor o comentário."
          />
        </label>
      </section>

      <section className="cartao">
        <h2>Ficou com alguma dúvida? Pergunte ao Monitor</h2>
        <label>
          Sua pergunta (opcional)
          <textarea
            rows={3}
            value={r.pergunta}
            onChange={(e) => mudar({ pergunta: e.target.value })}
            placeholder="Pode ser sobre outro ponto que apareceu na questão, ex.: 'isso é injúria ou calúnia?'"
          />
        </label>
      </section>

      {tentou && erros.length > 0 && (
        <div className="aviso-edital" role="alert">
          <strong>Falta pouco:</strong>
          <ul>
            {erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {erroGravar && (
        <p className="erro-texto" role="alert">
          {erroGravar}
        </p>
      )}
      <div className="acoes">
        <button onClick={salvar} disabled={salvando}>
          {salvando ? 'Salvando…' : id ? 'Salvar alterações' : 'Cadastrar questão'}
        </button>
        <a className="botao secundario" href={id ? href({ tela: 'questao', id }) : href({ tela: 'questoes' })}>
          Cancelar
        </a>
      </div>
      <p className="suave pequeno">O que você digita fica guardado neste aparelho enquanto escreve.</p>
    </div>
  );
}

const noIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const noAndroid = () => /Android/i.test(navigator.userAgent);

/** Ajuda curta: foto ou print, Android (Compartilhar) e iPhone (Atalho). */
function AjudaColar() {
  const iphone = noIphone();
  const android = noAndroid();
  return (
    <div className="colar-ajuda">
      <details>
        <summary>Só tenho uma foto ou um print da questão</summary>
        <p className="suave">
          O app não lê imagem, mas o celular lê por você. No iPhone, abra a foto e toque no texto (Texto ao Vivo), selecione tudo e toque em Copiar. No Android, abra a foto no Google Fotos e toque em Lens (ou segure o dedo sobre o texto), selecione e copie. Depois cole aqui em cima.
        </p>
      </details>
      {android && (
        <details>
          <summary>Mandar do Android pelo menu Compartilhar</summary>
          <p className="suave">
            Com o EstudeMais instalado na tela inicial (menu do Chrome, "Instalar app"), selecione o texto da questão no QConcursos, toque em Compartilhar e escolha EstudeMais. O formulário abre já com o texto da questão.
          </p>
        </details>
      )}
      {iphone && (
        <details>
          <summary>Mandar do iPhone pelo menu Compartilhar</summary>
          <p className="suave">O iPhone não deixa o app aparecer sozinho no menu Compartilhar. Você cria um Atalho uma vez só, e ele passa a aparecer lá:</p>
          <ol className="suave colar-passos">
            <li>Abra o app Atalhos e toque em + (novo atalho).</li>
            <li>Toque em "Adicionar Ação" e procure por "Receber". Escolha a ação que recebe o que veio da Folha de Compartilhamento, e deixe só "Texto" como tipo aceito.</li>
            <li>Adicione a ação que codifica um texto para endereço de internet (procure por "Codificar" ou "URL"; costuma se chamar "Codificar URL"). Ela deve usar a "Entrada da Folha de Compartilhamento".</li>
            <li>
              Adicione a ação "URL" e escreva: <code>https://estudemais-wheat.vercel.app/#/questao-nova?texto=</code> e, logo depois do sinal de igual, toque na variável com o resultado da ação anterior (o "Texto codificado").
            </li>
            <li>Adicione a ação que abre um endereço ("Abrir URLs") com essa URL.</li>
            <li>Dê o nome "Mandar ao EstudeMais" ao atalho (toque no nome, no alto).</li>
            <li>Toque no botão de detalhes do atalho (i) e ligue "Mostrar na Folha de Compartilhamento".</li>
          </ol>
          <p className="suave">
            Para usar: no QConcursos (ou em qualquer site), selecione o texto da questão, toque em Compartilhar e escolha "Mandar ao EstudeMais". O atalho abre o Safari: se o app pedir, entre na sua conta lá. Questões muito longas (mais de {LIMITE_ATALHO.toLocaleString('pt-BR')} letras) podem chegar cortadas; nesse caso, cole o texto na caixa acima.
          </p>
        </details>
      )}
    </div>
  );
}
