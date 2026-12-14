import { useEffect, useMemo, useState } from 'react';
import { Percentual } from '../components/Campos';
import { EncerrarConcurso } from '../components/EncerrarConcurso';
import { Icone } from '../components/Icone';
import { backend } from '../lib/backend';
import { ROTULO_SITUACAO, placarDaProva, planosEncerrados, resumoDoConcurso, type Placar } from '../lib/concursos';
import { formatarData } from '../lib/datas';
import { href, ir } from '../lib/rota';
import { useDados } from '../lib/store';
import { formatarDuracao } from '../lib/tempo';
import type { Plano } from '../lib/types';

const virgula = (n: number) => String(n).replace('.', ',');

/** "4 meses", "1 ano e 2 meses", "45 dias". */
function duracaoEmDias(dias: number): string {
  if (dias < 60) return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  const meses = Math.round(dias / 30.44);
  if (meses < 12) return `${meses} meses`;
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  return `${anos} ${anos === 1 ? 'ano' : 'anos'}${resto ? ` e ${resto} ${resto === 1 ? 'mês' : 'meses'}` : ''}`;
}

function TextoPlacar({ p }: { p: Placar }) {
  return (
    <>
      {p.acertos}/{p.questoes} <Percentual valor={p.pct} />
    </>
  );
}

/** Histórico dos concursos encerrados: como a pessoa estudou para cada prova e como se saiu. */
export function Concursos({ abrir }: { abrir?: string }) {
  const { dados } = useDados();
  const lista = planosEncerrados(dados.planos);

  useEffect(() => {
    if (abrir) setTimeout(() => document.getElementById(`c-${abrir}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 100);
  }, [abrir]);

  if (!lista.length) {
    return (
      <div className="pagina-concursos">
        <h1 className="titulo-pagina">Concursos encerrados</h1>
        <section className="vazio">
          <p>Nenhum concurso encerrado ainda.</p>
          <p className="suave">
            Quando a prova passar, abra o plano e toque em <strong>Encerrar concurso</strong>. Ele sai das abas, as revisões param de ser
            cobradas e fica aqui o histórico: quanto você estudou e como se saiu na prova.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="pagina-concursos">
      <h1 className="titulo-pagina">Concursos encerrados</h1>
      <p className="suave">Como você estudou para cada prova e como se saiu.</p>
      {lista.map((p) => (
        <CartaoConcurso key={p.id} plano={p} destaque={abrir === p.id} />
      ))}
    </div>
  );
}

function CartaoConcurso({ plano, destaque }: { plano: Plano; destaque: boolean }) {
  const { dados, acoes, executar, correlacoesTodas } = useDados();
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const resumo = useMemo(() => resumoDoConcurso(dados, plano.id, correlacoesTodas), [dados, plano.id, correlacoesTodas]);
  const r = plano.resultado;
  const situacao = r?.situacao ?? 'aguardando';
  const placar = placarDaProva(r);
  const naProva = resumo.materias.filter((m) => m.prova);
  const ordenadasProva = [...naProva].sort((a, b) => b.prova!.pct - a.prova!.pct);
  const semPlacar = situacao !== 'nao_fiz' && !placar && r?.nota == null;
  const pctEdital = resumo.assuntos ? Math.round((resumo.estudados / resumo.assuntos) * 100) : 0;

  const verArquivo = async () => {
    const url = r?.arquivo_path && (await executar(() => backend.urlPdf(r.arquivo_path!)));
    if (url) window.open(url, '_blank');
    else alert('O arquivo não está disponível (no modo local ele só fica acessível na sessão em que foi enviado).');
  };
  const reabrir = async () => {
    if (!confirm(`Reabrir "${plano.nome}"? Ele volta para as abas e as revisões que estavam pendentes voltam a ser cobradas.`)) return;
    setOcupado(true);
    const ok = await executar(() => acoes.reabrirPlano(plano.id));
    setOcupado(false);
    if (ok !== undefined) ir({ tela: 'plano', id: plano.id });
  };
  const excluir = async () => {
    if (!confirm(`Excluir de vez "${plano.nome}" e todo o histórico de estudos dele? Isso não pode ser desfeito.`)) return;
    setOcupado(true);
    await executar(() => acoes.excluirPlano(plano.id));
    setOcupado(false);
  };

  return (
    <section className={`cartao concurso ${destaque ? 'destacado' : ''}`} id={`c-${plano.id}`} style={{ ['--cor' as string]: plano.cor }}>
      <header className="concurso-cab">
        <div>
          <h2>{plano.nome}</h2>
          <p className="suave pequeno">
            {plano.orgao && <>{plano.orgao} · </>}
            {plano.data_prova ? `Prova em ${formatarData(plano.data_prova)}` : 'Sem data de prova'} · encerrado em {formatarData(plano.encerrado_em)}
          </p>
        </div>
        <span className={`selo-situacao ${situacao}`}>
          {situacao === 'aprovado' && <Icone nome="check" tamanho={16} />}
          {ROTULO_SITUACAO[situacao]}
        </span>
      </header>

      {situacao !== 'nao_fiz' && (
        <div className="concurso-resultado">
          {placar && (
            <div className="cartao-num">
              <strong>
                {placar.acertos}/{placar.questoes}
              </strong>
              <span>acertos na prova ({virgula(placar.pct)}%)</span>
            </div>
          )}
          {r?.nota != null && (
            <div className="cartao-num">
              <strong>{virgula(r.nota)}</strong>
              <span>
                nota final
                {r.nota_corte != null && (
                  <>
                    {' '}
                    · corte {virgula(r.nota_corte)}
                    {r.nota >= r.nota_corte ? (
                      <span className="sobe"> (+{virgula(Math.round((r.nota - r.nota_corte) * 100) / 100)})</span>
                    ) : (
                      <span className="desce"> (faltaram {virgula(Math.round((r.nota_corte - r.nota) * 100) / 100)})</span>
                    )}
                  </>
                )}
              </span>
            </div>
          )}
          {r?.colocacao && (
            <div className="cartao-num">
              <strong>{r.colocacao}</strong>
              <span>colocação</span>
            </div>
          )}
          {semPlacar && (
            <p className="suave concurso-sem-placar">
              Ainda sem o placar. Quando sair o resultado, toque em <strong>Preencher resultado</strong>.
            </p>
          )}
        </div>
      )}

      <h3 className="concurso-titulo">Como você estudou</h3>
      <ul className="concurso-estudo">
        {resumo.dias != null && resumo.inicio && (
          <li>
            <strong>{duracaoEmDias(resumo.dias)}</strong> de preparação{' '}
            <span className="suave">
              ({formatarData(resumo.inicio)} a {formatarData(resumo.fim)})
            </span>
          </li>
        )}
        <li>
          <strong>{formatarDuracao(resumo.segundos)}</strong> no cronômetro, em <strong>{resumo.diasEstudados}</strong>{' '}
          {resumo.diasEstudados === 1 ? 'dia' : 'dias'} de estudo
        </li>
        <li>
          <strong>
            {resumo.estudados} de {resumo.assuntos}
          </strong>{' '}
          assuntos do edital estudados ({pctEdital}%)
        </li>
        <li>
          <strong>{resumo.revisoes}</strong> {resumo.revisoes === 1 ? 'revisão feita' : 'revisões feitas'}
          {resumo.revisoes > 0 && <span className="suave"> ({Math.round((resumo.revisoesNoPrazo / resumo.revisoes) * 100)}% no prazo)</span>}
        </li>
        {resumo.media != null && (
          <li>
            Média de acertos estudando: <Percentual valor={resumo.media} />
          </li>
        )}
      </ul>

      {ordenadasProva.length >= 2 && (
        <p className="concurso-destaque">
          Na prova, você foi melhor em <strong>{ordenadasProva[0].nome}</strong> ({virgula(ordenadasProva[0].prova!.pct)}%) e teve mais dificuldade
          em <strong>{ordenadasProva[ordenadasProva.length - 1].nome}</strong> ({virgula(ordenadasProva[ordenadasProva.length - 1].prova!.pct)}%).
        </p>
      )}

      {resumo.materias.length > 0 && (
        <details className="concurso-materias" open={destaque || undefined}>
          <summary>Por matéria</summary>
          <ul>
            {resumo.materias.map((m) => (
              <li key={m.disciplina_id}>
                <span className="concurso-materia-nome">{m.nome}</span>
                <span className="concurso-materia-dados">
                  <span title="Tempo no cronômetro">{formatarDuracao(m.segundos)}</span>
                  {m.assuntos > 0 && (
                    <span title="Assuntos do edital estudados">
                      {m.estudados}/{m.assuntos} assuntos
                    </span>
                  )}
                  <span title="Média de acertos nos estudos e revisões">
                    estudando {m.media == null ? <span className="suave">—</span> : <Percentual valor={m.media} />}
                  </span>
                  {m.prova && (
                    <span title="Acertos na prova">
                      prova <TextoPlacar p={m.prova} />
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {r?.anotacoes && <p className="concurso-notas">{r.anotacoes}</p>}

      <div className="acoes concurso-acoes">
        <button className={semPlacar ? '' : 'secundario'} onClick={() => setEditando(true)} disabled={ocupado}>
          {semPlacar ? 'Preencher resultado' : 'Editar resultado'}
        </button>
        {r?.arquivo_path && (
          <button className="secundario" onClick={verArquivo}>
            Ver prova/gabarito
          </button>
        )}
        <a className="botao fantasma" href={href({ tela: 'plano', id: plano.id })}>
          Abrir o plano
        </a>
        <button className="fantasma" onClick={reabrir} disabled={ocupado}>
          Reabrir
        </button>
        <button className="link perigo" onClick={excluir} disabled={ocupado}>
          Excluir
        </button>
      </div>
      {editando && <EncerrarConcurso plano={plano} aoFechar={() => setEditando(false)} />}
    </section>
  );
}
