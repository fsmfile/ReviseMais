import { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { chegadaDoLink, esquecerLinkDeSenha, mesclagemDisponivel, modoLocal, supabase, tabelasFaltando, temLinkDeSenha } from './lib/backend';
import { MSG_LINK_VENCIDO } from './lib/linkDeSenha';
import { avisoSaiNoEvento, MARCADOR_NOVA_SENHA, recuperandoNoInicio, telaDaConta } from './lib/novaSenha';
import { nomeCurto } from './lib/abreviar';
import { useArrastarOrdem } from './lib/arrastar';
import { planosAtivos, planosEncerrados } from './lib/concursos';
import { hoje } from './lib/datas';
import { contarAFazer } from './lib/revisoes';
import { href, useRota, type Rota } from './lib/rota';
import { ProvedorDados, useDados } from './lib/store';
import { Calendario } from './pages/Calendario';
import { Concursos } from './pages/Concursos';
import { Comparar } from './pages/Comparar';
import { Repetidos } from './pages/Repetidos';
import { Desempenho } from './pages/Desempenho';
import { Hoje } from './pages/Hoje';
import { Login } from './pages/Login';
import { NovaSenha } from './pages/NovaSenha';
import { NovoPlano } from './pages/NovoPlano';
import { BarraCronometro, Estudar } from './pages/Estudar';
import { useCronometro, useDecorrido } from './lib/cronometro';
import { relogio } from './lib/tempo';
import { Historico } from './pages/Historico';
import { Painel } from './pages/Painel';
import { Tempo } from './pages/Tempo';
import { Plano } from './pages/Plano';
import { ResultadoAdvogando } from './pages/Advogando';
import { Foco } from './pages/Foco';
import { Mentor } from './components/Mentor';
import { Caderno, Questoes } from './pages/Questoes';
import { Questao } from './pages/Questao';
import { QuestaoForm } from './pages/QuestaoForm';
import { useQuestoes } from './lib/questoesStore';
import { Icone } from './components/Icone';
import { LinkPrivacidade } from './components/LinkPrivacidade';
import { VadeMecum } from './pages/VadeMecum';
import { editalParaVade, temDireito } from './lib/vade';

export function App() {
  const [sessao, setSessao] = useState<Session | null | undefined>(modoLocal ? null : undefined);
  // Chegou pelo link de nova senha (lido do endereço no carregamento do módulo) ou recarregou no meio da tela Nova senha.
  // O aviso de link vencido vale só para este momento: some ao trocar de tela, ao entrar e ao sair.
  const [avisoAtivo, setAvisoAtivo] = useState(chegadaDoLink === 'link_vencido');
  const [recuperando, setRecuperando] = useState(() => recuperandoNoInicio(chegadaDoLink, sessionStorage.getItem(MARCADOR_NOVA_SENHA)));
  // Chegou pelo link da administração (#token_hash=…): a tela Nova senha abre, com ou sem sessão, até salvar ou sair.
  const [comLink, setComLink] = useState(temLinkDeSenha);
  // Havia sessão antes deste evento? O Supabase manda SIGNED_IN também quando só recupera a sessão (voltar à aba).
  const haviaSessao = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSessao(data.session);
      if (!data.session) {
        setRecuperando(false);
        sessionStorage.removeItem(MARCADOR_NOVA_SENHA);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      setSessao(s);
      if (e === 'PASSWORD_RECOVERY') setRecuperando(true);
      if (avisoSaiNoEvento(e, haviaSessao.current)) setAvisoAtivo(false);
      haviaSessao.current = !!s;
      if (e === 'SIGNED_OUT') {
        setRecuperando(false);
        sessionStorage.removeItem(MARCADOR_NOVA_SENHA);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const tela = telaDaConta({ modoLocal, sessao: sessao === undefined ? undefined : !!sessao, recuperando, comLink });
  if (tela === 'carregando') return <div className="carregando">Carregando…</div>;
  if (tela === 'login') return <Login aviso={avisoAtivo ? MSG_LINK_VENCIDO : undefined} />;
  if (tela === 'nova_senha')
    return (
      <NovaSenha
        email={sessao?.user.email}
        comSessao={!!sessao}
        aoTerminar={() => {
          // Continuar, Agora não ou Ir para o login: o token do link é esquecido e sai do endereço (sem uso, o link vence sozinho).
          esquecerLinkDeSenha();
          setComLink(false);
          sessionStorage.removeItem(MARCADOR_NOVA_SENHA);
          setRecuperando(false);
        }}
      />
    );
  return (
    <ProvedorDados chave={sessao?.user.id ?? 'local'}>
      <Estrutura email={sessao?.user.email} aviso={avisoAtivo ? MSG_LINK_VENCIDO : undefined} aoTrocarRota={() => setAvisoAtivo(false)} />
    </ProvedorDados>
  );
}

/** Verdadeiro em telas largas (PC): o menu fica fixo na lateral. Abaixo disso, barra no rodapé. */
function useTelaLarga() {
  const consulta = '(min-width: 1024px)';
  const [larga, setLarga] = useState(() => window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const f = () => setLarga(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return larga;
}

type ItemMenu = { rota: Rota; icone: string; rotulo: string };
const PRINCIPAIS: ItemMenu[] = [
  { rota: { tela: 'hoje' }, icone: 'hoje', rotulo: 'Revisões de hoje' },
  { rota: { tela: 'painel' }, icone: 'painel', rotulo: 'Painel' },
  { rota: { tela: 'tempo' }, icone: 'cronometro', rotulo: 'Tempo de estudo' },
  { rota: { tela: 'desempenho' }, icone: 'evolucao', rotulo: 'Evolução dos acertos' },
  { rota: { tela: 'historico' }, icone: 'historico', rotulo: 'Histórico' },
  { rota: { tela: 'foco' }, icone: 'foco', rotulo: 'Mentor de foco' },
  { rota: { tela: 'questoes' }, icone: 'questoes', rotulo: 'Minhas questões' },
  { rota: { tela: 'caderno' }, icone: 'caderno', rotulo: 'Meu caderno' },
];
const FERRAMENTAS: ItemMenu[] = [
  { rota: { tela: 'comparar' }, icone: 'comparar', rotulo: 'Comparar editais' },
  { rota: { tela: 'repetidos' }, icone: 'mesclar', rotulo: 'Assuntos repetidos' },
  { rota: { tela: 'calendario' }, icone: 'calendario', rotulo: 'Alertas no calendário' },
];
/** "Assuntos repetidos" só aparece com a migração 0007 no banco (sem ela não há como mesclar). */
const disponivel = (it: ItemMenu) => it.rota.tela !== 'repetidos' || mesclagemDisponivel();
/** O Vade só aparece para quem tem plano com disciplina jurídica (temDireito). */
const VADE: ItemMenu = { rota: { tela: 'vade' }, icone: 'balanca', rotulo: 'Vade Mecum' };
const CONCURSOS: ItemMenu = { rota: { tela: 'concursos' }, icone: 'trofeu', rotulo: 'Concursos encerrados' };
/** O que aparece em "Mais" (celular e tablet): tudo o que não está na barra inferior. */
const SECOES: { titulo: string; itens: ItemMenu[] }[] = [
  { titulo: 'Acompanhamento', itens: PRINCIPAIS.slice(3, 6) },
  { titulo: 'Questões', itens: PRINCIPAIS.slice(6) },
  { titulo: 'Planos e editais', itens: [{ rota: { tela: 'novo' }, icone: 'mais', rotulo: 'Novo plano' }, CONCURSOS, FERRAMENTAS[0], FERRAMENTAS[1]] },
  { titulo: 'Consulta', itens: [VADE] },
  { titulo: 'Avisos', itens: [FERRAMENTAS[2]] },
];

function Estrutura({ email, aviso, aoTrocarRota }: { email?: string; aviso?: string; aoTrocarRota: () => void }) {
  const rota = useRota();
  // O aviso de link vencido some na primeira troca de rota.
  const rotaInicial = useRef(rota);
  useEffect(() => {
    if (rota !== rotaInicial.current) aoTrocarRota();
  }, [rota, aoTrocarRota]);
  const larga = useTelaLarga();
  // Cadastrar ou editar questão: nada fica por cima dos campos (o cronômetro vai para o alto da página e o Mentor espera).
  const cadastrando = rota.tela === 'questao-nova' || rota.tela === 'questao-editar';
  const { dados, carregando, acoes, executar } = useDados();
  // Concurso encerrado sai das abas (fica em Concursos encerrados).
  const planos = planosAtivos(dados.planos);
  const temEncerrados = planosEncerrados(dados.planos).length > 0;
  const edital = useMemo(() => editalParaVade({ ...dados, planos }), [dados, planos]);
  const temVade = temDireito({ ...dados, planos });
  // A janela do Vade só nasce na primeira visita e depois fica viva (escondida fora de #/vade).
  const [vadeAberto, setVadeAberto] = useState(false);
  useEffect(() => {
    if (rota.tela === 'vade') setVadeAberto(true);
  }, [rota]);
  const porId = new Map(planos.map((p) => [p.id, p]));
  const nomes = planos.map((p) => p.nome);
  // Planos: segurar e arrastar (toque) ou arrastar com o mouse para mudar a ordem.
  // No celular ficam em faixa (eixo x); no PC, em lista na lateral (eixo y).
  const arraste = useArrastarOrdem(
    planos.map((p) => p.id),
    (ids) => executar(() => acoes.ordenarPlanos(ids)),
    larga ? { eixo: 'y' } : { eixo: 'x', rolador: () => arraste.lista.current },
  );
  const [menuAberto, setMenuAberto] = useState(false);
  useEffect(() => setMenuAberto(false), [rota, larga]);
  const { novas: questoesNovas } = useQuestoes();
  // Um por assunto (ou grupo mesclado), por mais marcos que tenham vencido.
  const pendHoje = contarAFazer(dados, hoje()).total;

  useEffect(() => {
    document.title = pendHoje ? `(${pendHoje}) EstudeMais` : 'EstudeMais';
  }, [pendHoje]);

  const marca = (
    <a className="marca-app" href={href({ tela: 'hoje' })} aria-label="EstudeMais: início">
      <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={30} height={30} />
      <span className="nome-app">
        Estude<span className="nome-mais">Mais</span>
      </span>
    </a>
  );
  const linksPlanos = arraste.ordem.map((id) => {
    const p = porId.get(id)!;
    return (
      <a
        key={p.id}
        data-ordem-id={p.id}
        href={href({ tela: 'plano', id: p.id })}
        className={`aba ${rota.tela === 'plano' && rota.id === p.id ? 'ativa' : ''} ${arraste.arrastando === p.id ? 'arrastando' : ''}`}
        style={{ ['--cor' as string]: p.cor }}
        title={`${p.nome} — segure e arraste para mudar a ordem`}
        draggable={false}
        {...arraste.segurar(p.id)}
      >
        <span className="bolinha" />
        <span className="aba-nome">{larga ? p.nome : nomeCurto(p.nome, nomes)}</span>
      </a>
    );
  });
  const novoPlano = (
    <a href={href({ tela: 'novo' })} className={`aba nova ${rota.tela === 'novo' ? 'ativa' : ''}`}>
      <Icone nome="mais" tamanho={16} /> Novo plano
    </a>
  );
  const sair = supabase ? (
    <button className="link-menu" onClick={() => supabase!.auth.signOut({ scope: 'local' })}>
      <Icone nome="sair" tamanho={18} />
      <span>Sair</span>
    </button>
  ) : null;

  return (
    <div className={`casca ${larga ? 'larga' : 'estreita'}`}>
      {larga ? (
        <aside className="lateral">
          {marca}
          <BotaoEstudar />
          <nav aria-label="Menu" className="lateral-nav">
            {PRINCIPAIS.map((it) => (
              <LinkMenu key={it.rotulo} item={it} rota={rota} contador={it.rota.tela === 'hoje' ? pendHoje : it.rota.tela === 'questoes' ? questoesNovas : 0} />
            ))}
            {temVade && <LinkMenu item={VADE} rota={rota} />}
            <p className="menu-titulo">Planos de estudo</p>
            <div className={`lateral-planos ${arraste.arrastando ? 'reordenando' : ''}`} ref={arraste.lista as React.RefObject<HTMLDivElement>}>
              {linksPlanos}
            </div>
            {novoPlano}
            {temEncerrados && <LinkMenu item={CONCURSOS} rota={rota} />}
            <p className="menu-titulo">Ferramentas</p>
            {FERRAMENTAS.filter(disponivel).map((it) => (
              <LinkMenu key={it.rotulo} item={it} rota={rota} />
            ))}
          </nav>
          <div className="lateral-rodape">
            {email && (
              <p className="pequeno suave menu-email" title={email}>
                {email}
              </p>
            )}
            {sair}
            <LinkPrivacidade />
            <p className="rodape-versao">
              versão {__VERSAO__} · {__DATA_BUILD__} UTC
            </p>
          </div>
        </aside>
      ) : (
        <header className="topo">
          <div className="topo-linha">
            {marca}
            <nav className={`abas ${arraste.arrastando ? 'reordenando' : ''}`} aria-label="Planos de estudo" ref={arraste.lista as React.RefObject<HTMLElement>}>
              {linksPlanos}
              {novoPlano}
            </nav>
          </div>
        </header>
      )}
      {menuAberto && (
        <MenuLateral rota={rota} email={email} contadores={{ questoes: questoesNovas }} temEncerrados={temEncerrados} temVade={temVade} aoFechar={() => setMenuAberto(false)} sair={sair} />
      )}
      <div className="conteudo">
        {aviso && (
          <p className="erro-texto" role="status">
            {aviso}
          </p>
        )}
        {!modoLocal && tabelasFaltando.has('sessoes') && (
          <div className="aviso-local">
            Para usar o cronômetro, o tempo de estudo e as cores personalizadas, rode no Supabase o arquivo <code>supabase/migrations/0002_sessoes_e_cores.sql</code> (SQL Editor → Run).
          </div>
        )}
        {modoLocal && (
          <div className="aviso-local">
            Modo local: os dados ficam só neste navegador. Configure o Supabase (veja o README) para ter login e sincronizar entre aparelhos.
          </div>
        )}
        <main>
          {rota.tela === 'vade' ? null : carregando ? (
            <div className="carregando">Carregando seus estudos…</div>
          ) : rota.tela === 'plano' ? (
            <Plano key={rota.id} id={rota.id} destaque={rota.assunto} />
          ) : rota.tela === 'estudar' ? (
            <Estudar key={rota.assunto ?? ''} assuntoId={rota.assunto} />
          ) : rota.tela === 'historico' ? (
            <Historico />
          ) : rota.tela === 'tempo' ? (
            <Tempo />
          ) : rota.tela === 'painel' ? (
            <Painel />
          ) : rota.tela === 'novo' ? (
            <NovoPlano />
          ) : rota.tela === 'importar' ? (
            <NovoPlano key={rota.id} planoId={rota.id} />
          ) : rota.tela === 'desempenho' ? (
            <Desempenho />
          ) : rota.tela === 'comparar' ? (
            <Comparar />
          ) : rota.tela === 'repetidos' ? (
            <Repetidos />
          ) : rota.tela === 'advogando' ? (
            <ResultadoAdvogando key={rota.busca} busca={rota.busca} />
          ) : rota.tela === 'foco' ? (
            <Foco />
          ) : rota.tela === 'calendario' ? (
            <Calendario />
          ) : rota.tela === 'concursos' ? (
            <Concursos abrir={rota.id} />
          ) : rota.tela === 'questoes' ? (
            <Questoes />
          ) : rota.tela === 'caderno' ? (
            <Caderno />
          ) : rota.tela === 'questao-nova' ? (
            <QuestaoForm texto={rota.texto} />
          ) : rota.tela === 'questao-editar' ? (
            <QuestaoForm key={rota.id} id={rota.id} />
          ) : rota.tela === 'questao' ? (
            <Questao key={rota.id} id={rota.id} />
          ) : (
            <Hoje />
          )}
        </main>
        {vadeAberto && <VadeMecum ativa={rota.tela === 'vade'} edital={edital} />}
        {!larga && rota.tela !== 'vade' && (
          <footer className="rodape-versao">
            EstudeMais · versão {__VERSAO__} · {__DATA_BUILD__} UTC
          </footer>
        )}
      </div>
      {rota.tela !== 'estudar' && !cadastrando && <BarraCronometro />}
      <Mentor quieto={cadastrando} />
      {!larga && (
        <nav className="barra-inferior" aria-label="Principal">
          <LinkBarra item={PRINCIPAIS[0]} rotulo="Hoje" rota={rota} contador={pendHoje} />
          <LinkBarra item={PRINCIPAIS[1]} rotulo="Painel" rota={rota} />
          <BotaoEstudarBarra ativa={rota.tela === 'estudar'} />
          <LinkBarra item={PRINCIPAIS[2]} rotulo="Tempo" rota={rota} />
          <button className={`barra-item ${menuAberto ? 'ativa' : ''}`} aria-label="Abrir menu" aria-expanded={menuAberto} onClick={() => setMenuAberto(true)}>
            <span className="barra-icone">
              <Icone nome="menu" tamanho={22} />
              {questoesNovas > 0 && <span className="contador">{questoesNovas}</span>}
            </span>
            <span>Mais</span>
          </button>
        </nav>
      )}
    </div>
  );
}

function LinkMenu({ item, rota, contador = 0 }: { item: ItemMenu; rota: Rota; contador?: number }) {
  return (
    <a href={href(item.rota)} className={`link-menu ${rota.tela === item.rota.tela ? 'ativa' : ''}`}>
      <Icone nome={item.icone} tamanho={18} />
      <span>{item.rotulo}</span>
      {contador > 0 && <span className="contador">{contador}</span>}
    </a>
  );
}

function LinkBarra({ item, rotulo, rota, contador = 0 }: { item: ItemMenu; rotulo: string; rota: Rota; contador?: number }) {
  const ativa = rota.tela === item.rota.tela;
  return (
    <a href={href(item.rota)} className={`barra-item ${ativa ? 'ativa' : ''}`} aria-current={ativa ? 'page' : undefined}>
      <span className="barra-icone">
        <Icone nome={item.icone} tamanho={22} />
        {contador > 0 && <span className="contador">{contador}</span>}
      </span>
      <span>{rotulo}</span>
    </a>
  );
}

/** "Mais" (celular e tablet): o que não cabe na barra inferior. */
function MenuLateral({
  rota,
  email,
  aoFechar,
  sair,
  contadores,
  temEncerrados,
  temVade,
}: {
  rota: Rota;
  email?: string;
  aoFechar: () => void;
  sair: React.ReactNode;
  contadores: { questoes: number };
  temEncerrados: boolean;
  temVade: boolean;
}) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [aoFechar]);
  return (
    <div className="menu-fundo" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <nav className="menu-lateral" aria-label="Menu">
        <div className="menu-cab">
          <strong>Mais</strong>
          <button className="icone" aria-label="Fechar menu" onClick={aoFechar}>
            <Icone nome="fechar" />
          </button>
        </div>
        {SECOES.map((s) => ({ ...s, itens: s.itens.filter((it) => disponivel(it) && (it !== CONCURSOS || temEncerrados) && (it !== VADE || temVade)) })).filter((s) => s.itens.length > 0).map((s) => (
          <div key={s.titulo} className="menu-secao">
            <p className="menu-titulo">{s.titulo}</p>
            {s.itens.map((it) => (
              <LinkMenu key={it.rotulo} item={it} rota={rota} contador={it.rota.tela === 'questoes' ? contadores.questoes : 0} />
            ))}
          </div>
        ))}
        {sair && (
          <div className="menu-secao">
            <p className="menu-titulo">Conta</p>
            {email && <p className="pequeno suave menu-email">{email}</p>}
            {sair}
            <LinkPrivacidade />
          </div>
        )}
      </nav>
    </div>
  );
}

/** Menu lateral (PC): "Estudar" ou, com cronômetro ativo, o relógio correndo. */
function BotaoEstudar() {
  const crono = useCronometro();
  const seg = useDecorrido(crono);
  if (!crono)
    return (
      <a className="botao botao-estudar" href={href({ tela: 'estudar' })}>
        <Icone nome="play" tamanho={18} /> Estudar
      </a>
    );
  return (
    <a
      className={`botao botao-estudar ativo ${crono.rodandoDesde ? '' : 'pausado'}`}
      href={href({ tela: 'estudar' })}
      aria-label={`${crono.rodandoDesde ? 'Estudando' : 'Pausado'}: ${crono.materia}, ${relogio(seg)}`}
    >
      <span className={`ponto-vivo ${crono.rodandoDesde ? '' : 'pausado'}`} /> {relogio(seg)}
    </a>
  );
}

/** Barra inferior (celular e tablet): o botão do meio, sempre ao alcance do polegar. */
function BotaoEstudarBarra({ ativa }: { ativa: boolean }) {
  const crono = useCronometro();
  return (
    <a href={href({ tela: 'estudar' })} className={`barra-item central ${ativa ? 'ativa' : ''}`} aria-current={ativa ? 'page' : undefined}>
      <span className={`barra-central ${crono?.rodandoDesde ? 'rodando' : ''}`}>
        <Icone nome={crono ? 'cronometro' : 'play'} tamanho={22} />
      </span>
      <span>{crono ? 'Estudando' : 'Estudar'}</span>
    </a>
  );
}
