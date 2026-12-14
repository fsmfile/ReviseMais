import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { alturaDescontadaDoCronometro, lerMensagemDoVade, paginaEhDoVade, PAGINA_VADE, type EditalDoAnfitriao } from '../lib/vade';
import { useCronometro } from '../lib/cronometro';

const ESPERA_MS = 15000;

/**
 * Vade Mecum do Tô Advogando numa janela interna do mesmo endereço (o Vercel repassa /vade-mecum/* ao Worker).
 * Fica montada depois da primeira visita e é escondida (não desmontada) fora de #/vade, para voltar ao mesmo ponto.
 * O título da janela do navegador não muda com `vade:titulo`: ele vai só para o título acessível da janela interna.
 */
export function VadeMecum({ ativa, edital }: { ativa: boolean; edital: EditalDoAnfitriao }) {
  const raiz = useRef<HTMLDivElement>(null);
  const janela = useRef<HTMLIFrameElement>(null);
  const [tentativa, setTentativa] = useState(0);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'falhou'>('carregando');
  const [titulo, setTitulo] = useState('Vade Mecum');
  const cronometroLigado = useCronometro() !== null;
  const texto = JSON.stringify(edital);
  const ultimoTexto = useRef(texto);
  ultimoTexto.current = texto;

  const mandarEdital = () => {
    // O destino é o mesmo endereço do app: o edital não sai daqui.
    janela.current?.contentWindow?.postMessage({ tipo: 'vade:edital', edital: JSON.parse(ultimoTexto.current) }, location.origin);
  };

  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      const m = lerMensagemDoVade(e, janela.current?.contentWindow, location.origin);
      if (!m) return;
      if (m.tipo === 'vade:pronto') {
        setEstado('pronto');
        mandarEdital();
      } else if (m.tipo === 'vade:titulo') setTitulo(m.titulo || 'Vade Mecum');
    };
    window.addEventListener('message', ouvir);
    return () => window.removeEventListener('message', ouvir);
  }, []);

  // Os planos mudaram: manda de novo.
  useEffect(() => {
    if (estado === 'pronto') mandarEdital();
  }, [texto, estado]);

  // Sem `vade:pronto` em 15 s: avisa, e o resto do app segue normal.
  useEffect(() => {
    if (estado !== 'carregando') return;
    const t = setTimeout(() => setEstado((e) => (e === 'carregando' ? 'falhou' : e)), ESPERA_MS);
    return () => clearTimeout(t);
  }, [estado, tentativa]);

  // A janela ocupa a área principal inteira: mede o que está acima dela (aviso, cabeçalho) para a altura fechar sem rolagem dupla.
  useLayoutEffect(() => {
    const medir = () => {
      const el = raiz.current;
      if (el && ativa) el.style.setProperty('--vade-topo', `${Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY))}px`);
    };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [ativa]);

  // A barra do cronômetro é fixa e fica por cima do rodapé do Vade (barra do grifo, nota, player do Ouvir): a janela perde a altura dela.
  useLayoutEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const medir = () => {
      const barra = ativa && cronometroLigado ? document.querySelector<HTMLElement>('.barra-cronometro') : null;
      el.style.setProperty('--vade-cronometro', `${alturaDescontadaDoCronometro(barra ? barra.getBoundingClientRect().height : null)}px`);
    };
    medir();
    window.addEventListener('resize', medir);
    const t = setTimeout(medir, 0); // a barra pode ser desenhada depois deste efeito
    return () => {
      window.removeEventListener('resize', medir);
      clearTimeout(t);
    };
  }, [ativa, cronometroLigado]);

  // A página carregou, mas não é o Vade (a Vercel devolveu o erro do repasse): avisa na hora, sem esperar os 15 s.
  const aoCarregar = () => {
    let doc: Document | null = null;
    try {
      doc = janela.current?.contentDocument ?? null; // do mesmo endereço: dá para ler
    } catch {
      doc = null;
    }
    if (!paginaEhDoVade(doc)) setEstado('falhou');
  };

  const tentarDeNovo = () => {
    setEstado('carregando');
    setTentativa((n) => n + 1);
  };

  return (
    <div ref={raiz} className="vade-janela" style={ativa ? undefined : { display: 'none' }}>
      {estado === 'falhou' && (
        <div className="vade-aviso" role="alert">
          <p>
            <strong>O Vade Mecum não respondeu agora.</strong>
          </p>
          <p className="suave pequeno">O resto do EstudeMais continua funcionando. Confira a internet e tente de novo.</p>
          <button onClick={tentarDeNovo}>Tentar de novo</button>
        </div>
      )}
      {estado === 'carregando' && <div className="carregando vade-carregando">Abrindo o Vade Mecum…</div>}
      <iframe
        key={tentativa}
        ref={janela}
        title={titulo}
        src={PAGINA_VADE}
        className="vade-quadro"
        // Montada desde já (para carregar), mas invisível até o `vade:pronto`: a página de erro do repasse nunca aparece por baixo do aviso.
        style={estado === 'falhou' ? { display: 'none' } : estado === 'carregando' ? { visibility: 'hidden' } : undefined}
        onLoad={aoCarregar}
      />
    </div>
  );
}
