import { useMemo, useState } from 'react';
import { backend } from '../lib/backend';
import { ROTULO_SITUACAO, assuntosEmUso, estaEncerrado, placarDaProva, placarDe, resultadoVazio, revisoesSemUso } from '../lib/concursos';
import { ir } from '../lib/rota';
import { useDados } from '../lib/store';
import type { Plano, ProvaMateria, ResultadoProva, SituacaoProva } from '../lib/types';
import { Modal } from './Modal';

const SITUACOES: SituacaoProva[] = ['aguardando', 'aprovado', 'nao_aprovado', 'nao_fiz'];

const texto = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
/** Número com vírgula ou ponto decimal ("78,5", "78.5", "1.234,5"); vazio = null. */
function lerNumero(v: string): number | null | 'invalido' {
  const t = v.includes(',') ? v.trim().replace(/\./g, '').replace(',', '.') : v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isNaN(n) ? 'invalido' : n;
}
function lerContagem(v: string): number | null | 'invalido' {
  if (!v.trim()) return null;
  const n = Number(v.trim());
  return Number.isInteger(n) && n >= 0 ? n : 'invalido';
}

/**
 * Encerrar o concurso (a prova passou) ou corrigir o resultado depois. Tudo é opcional: o resultado costuma sair
 * semanas depois da prova, e a pessoa pode voltar aqui pela tela Concursos encerrados.
 */
export function EncerrarConcurso({ plano, aoFechar }: { plano: Plano; aoFechar: () => void }) {
  const { dados, acoes, executar, correlacoesTodas } = useDados();
  const editando = estaEncerrado(plano);
  const r0 = plano.resultado ?? resultadoVazio();
  const disciplinas = useMemo(
    () => dados.disciplinas.filter((d) => d.plano_id === plano.id).sort((a, b) => a.ordem - b.ordem),
    [dados.disciplinas, plano.id],
  );
  const [dataProva, setDataProva] = useState(plano.data_prova ?? '');
  const [situacao, setSituacao] = useState<SituacaoProva>(r0.situacao);
  const [questoes, setQuestoes] = useState(texto(r0.questoes));
  const [acertos, setAcertos] = useState(texto(r0.acertos));
  const [nota, setNota] = useState(texto(r0.nota));
  const [notaCorte, setNotaCorte] = useState(texto(r0.nota_corte));
  const [colocacao, setColocacao] = useState(r0.colocacao ?? '');
  const [anotacoes, setAnotacoes] = useState(r0.anotacoes ?? '');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [porMateriaAberto, setPorMateriaAberto] = useState(r0.por_materia.length > 0);
  // Por matéria: as disciplinas do plano e, no fim, as que estavam no resultado e foram apagadas do plano.
  const [materias, setMaterias] = useState<{ disciplina_id: string; nome: string; questoes: string; acertos: string }[]>(() => {
    const salvas = new Map(r0.por_materia.map((m) => [m.disciplina_id, m]));
    const doPlano = disciplinas.map((d) => ({
      disciplina_id: d.id,
      nome: d.nome,
      questoes: texto(salvas.get(d.id)?.questoes),
      acertos: texto(salvas.get(d.id)?.acertos),
    }));
    const ids = new Set(disciplinas.map((d) => d.id));
    const antigas = r0.por_materia.filter((m) => !ids.has(m.disciplina_id)).map((m) => ({ ...m, questoes: texto(m.questoes), acertos: texto(m.acertos) }));
    return [...doPlano, ...antigas];
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Quantas revisões param e quantas continuam (o assunto também serve a um plano ativo).
  const revisoes = useMemo(() => {
    if (editando) return null;
    const encerrados = new Set([...dados.planos.filter(estaEncerrado).map((p) => p.id), plano.id]);
    const discs = new Set(disciplinas.map((d) => d.id));
    const doPlano = new Set(dados.assuntos.filter((a) => discs.has(a.disciplina_id)).map((a) => a.id));
    const pendentes = dados.revisoes.filter((r) => !r.concluida_em && doPlano.has(r.assunto_id));
    const emUso = assuntosEmUso(dados, correlacoesTodas, encerrados);
    const param = revisoesSemUso(dados, correlacoesTodas, encerrados).filter((r) => doPlano.has(r.assunto_id)).length;
    const continuam = new Set(pendentes.filter((r) => emUso.has(r.assunto_id)).map((r) => r.assunto_id)).size;
    return { param, continuam };
  }, [editando, dados, correlacoesTodas, plano.id, disciplinas]);

  const fezProva = situacao !== 'nao_fiz';
  const placarAgora = placarDaProva(montar(true));
  const qDireto = lerContagem(questoes);
  const aDireto = lerContagem(acertos);
  const somaDasMaterias = !placarDe(typeof qDireto === 'number' ? qDireto : null, typeof aDireto === 'number' ? aDireto : null);

  /** Monta o resultado a partir do formulário; `silencioso` não acusa erro (para a prévia do placar). */
  function montar(silencioso = false): ResultadoProva | null {
    const falha = (m: string) => {
      if (!silencioso) setErro(m);
      return null;
    };
    const q = lerContagem(questoes);
    const a = lerContagem(acertos);
    const n = lerNumero(nota);
    const c = lerNumero(notaCorte);
    if (fezProva) {
      if (q === 'invalido' || a === 'invalido') return falha('Questões e acertos são números inteiros.');
      if (q != null && a != null && a > q) return falha('Os acertos não podem passar do número de questões.');
      if (n === 'invalido' || c === 'invalido') return falha('A nota e a nota de corte são números (ex.: 78,5).');
    }
    const pm: ProvaMateria[] = [];
    if (fezProva && porMateriaAberto) {
      for (const m of materias) {
        const mq = lerContagem(m.questoes);
        const ma = lerContagem(m.acertos);
        if (mq === 'invalido' || ma === 'invalido') return falha(`${m.nome}: questões e acertos são números inteiros.`);
        if (mq != null && ma != null && ma > mq) return falha(`${m.nome}: os acertos não podem passar do número de questões.`);
        if (mq != null || ma != null) pm.push({ disciplina_id: m.disciplina_id, nome: m.nome, questoes: mq, acertos: ma });
      }
    }
    return {
      situacao,
      questoes: fezProva && q !== 'invalido' ? q : null,
      acertos: fezProva && a !== 'invalido' ? a : null,
      nota: fezProva && n !== 'invalido' ? n : null,
      nota_corte: fezProva && c !== 'invalido' ? c : null,
      colocacao: fezProva ? colocacao.trim() || null : null,
      por_materia: pm,
      anotacoes: anotacoes.trim() || null,
      arquivo_path: plano.resultado?.arquivo_path ?? null,
    };
  }

  const salvar = async () => {
    setErro(null);
    const resultado = montar();
    if (!resultado) return;
    setSalvando(true);
    const ok = await executar(async () => {
      if (arquivo) resultado.arquivo_path = await acoes.enviarArquivoProva(plano.id, arquivo);
      if (editando) await acoes.atualizarPlano(plano.id, { resultado, data_prova: dataProva || null });
      else await acoes.encerrarPlano(plano.id, { resultado, data_prova: dataProva || null });
      return true;
    });
    setSalvando(false);
    if (!ok) return;
    aoFechar();
    if (!editando) ir({ tela: 'concursos', id: plano.id });
  };

  const verArquivo = async () => {
    const url = plano.resultado?.arquivo_path && (await executar(() => backend.urlPdf(plano.resultado!.arquivo_path!)));
    if (url) window.open(url, '_blank');
    else alert('O arquivo não está disponível (no modo local ele só fica acessível na sessão em que foi enviado).');
  };

  const mudarMateria = (i: number, campo: 'questoes' | 'acertos', v: string) =>
    setMaterias((l) => l.map((m, k) => (k === i ? { ...m, [campo]: v.replace(/\D/g, '') } : m)));

  return (
    <Modal titulo={editando ? 'Resultado da prova' : 'Encerrar concurso'} aoFechar={aoFechar}>
      <div className="encerrar">
        {!editando && (
          <p className="encerrar-intro">
            <strong>{plano.nome}</strong> sai das abas e as revisões dele param de ser cobradas. Tudo o que você estudou fica guardado em
            Concursos encerrados, e dá para reabrir quando quiser.
          </p>
        )}
        {revisoes && (revisoes.param > 0 || revisoes.continuam > 0) && (
          <p className="pequeno suave">
            {revisoes.param > 0 && <>{revisoes.param === 1 ? '1 revisão pendente deixa' : `${revisoes.param} revisões pendentes deixam`} de ser cobrada{revisoes.param === 1 ? '' : 's'}. </>}
            {revisoes.continuam > 0 && (
              <>
                {revisoes.continuam === 1 ? '1 assunto continua' : `${revisoes.continuam} assuntos continuam`} com revisão, porque também
                {revisoes.continuam === 1 ? ' cai' : ' caem'} em outro plano seu.
              </>
            )}
          </p>
        )}

        <label>
          Data da prova
          <input type="date" value={dataProva} onChange={(e) => setDataProva(e.target.value)} />
        </label>

        <fieldset className="qst-escolha">
          <legend>Como foi?</legend>
          <div className="encerrar-situacoes">
            {SITUACOES.map((s) => (
              <button key={s} type="button" className={`chip ${situacao === s ? 'sel' : ''}`} aria-pressed={situacao === s} onClick={() => setSituacao(s)}>
                {ROTULO_SITUACAO[s]}
              </button>
            ))}
          </div>
        </fieldset>

        {fezProva && (
          <>
            <p className="encerrar-subtitulo">
              Placar <span className="suave pequeno">(se já souber; dá para preencher depois)</span>
            </p>
            <div className="grade-form encerrar-placar">
              <label>
                Questões
                <input inputMode="numeric" placeholder="ex.: 100" value={questoes} onChange={(e) => setQuestoes(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label>
                Acertos
                <input inputMode="numeric" placeholder="ex.: 72" value={acertos} onChange={(e) => setAcertos(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label>
                Nota final
                <input inputMode="decimal" placeholder="opcional" value={nota} onChange={(e) => setNota(e.target.value.replace(/[^\d.,-]/g, ''))} />
              </label>
              <label>
                Nota de corte
                <input inputMode="decimal" placeholder="opcional" value={notaCorte} onChange={(e) => setNotaCorte(e.target.value.replace(/[^\d.,-]/g, ''))} />
              </label>
            </div>
            {placarAgora && (
              <p className="pequeno encerrar-pct">
                {placarAgora.acertos} de {placarAgora.questoes}: <strong>{String(placarAgora.pct).replace('.', ',')}% de acertos</strong>
                {somaDasMaterias && ' (soma das matérias)'}
              </p>
            )}
            <label>
              Colocação
              <input placeholder="opcional, ex.: 123º de 4.500" value={colocacao} onChange={(e) => setColocacao(e.target.value)} />
            </label>

            {disciplinas.length > 0 || materias.length > 0 ? (
              porMateriaAberto ? (
                <div className="encerrar-materias">
                  <p className="encerrar-subtitulo">
                    Acertos por matéria <span className="suave pequeno">(preencha só as que souber)</span>
                  </p>
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Matéria</th>
                        <th>Questões</th>
                        <th>Acertos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {materias.map((m, i) => (
                        <tr key={m.disciplina_id}>
                          <td>{m.nome}</td>
                          <td>
                            <input inputMode="numeric" aria-label={`Questões de ${m.nome}`} value={m.questoes} onChange={(e) => mudarMateria(i, 'questoes', e.target.value)} />
                          </td>
                          <td>
                            <input inputMode="numeric" aria-label={`Acertos em ${m.nome}`} value={m.acertos} onChange={(e) => mudarMateria(i, 'acertos', e.target.value)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <button type="button" className="fantasma encerrar-abrir-materias" onClick={() => setPorMateriaAberto(true)}>
                  + Contar os acertos por matéria
                </button>
              )
            ) : null}
          </>
        )}

        <label>
          Prova ou gabarito (PDF ou foto)
          <input type="file" accept="application/pdf,image/*" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </label>
        {plano.resultado?.arquivo_path && !arquivo && (
          <p className="pequeno">
            <button type="button" className="link" onClick={verArquivo}>
              Ver o arquivo guardado
            </button>{' '}
            <span className="suave">(escolher outro substitui este)</span>
          </p>
        )}

        <label>
          Anotações
          <textarea
            rows={3}
            placeholder="O que funcionou, o que você faria diferente, como foi o dia da prova…"
            value={anotacoes}
            onChange={(e) => setAnotacoes(e.target.value)}
          />
        </label>

        {erro && (
          <p className="erro-texto" role="alert">
            {erro}
          </p>
        )}
      </div>
      <footer>
        <button className="secundario" onClick={aoFechar} disabled={salvando}>
          Cancelar
        </button>
        <button onClick={salvar} disabled={salvando}>
          {salvando ? 'Salvando…' : editando ? 'Salvar' : 'Encerrar concurso'}
        </button>
      </footer>
    </Modal>
  );
}
