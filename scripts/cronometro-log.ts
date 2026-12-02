// Mostra o registro do cronômetro de uma pessoa (tabela cronometro_eventos, migração 0009), para conferir
// reclamação de tempo que sumiu ("zerou o cronômetro"). Só lê.
//   npm run cronometro:log -- <começo do e-mail> [AAAA-MM-DD]      (sem dia: últimos 2 dias)
// Precisa do TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO válido no .env do AdvogandoGame.
import { lit, sql } from './monitor/api';

const relogio = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};

async function main() {
  const [quem, dia] = process.argv.slice(2).filter((a) => a !== '--');
  if (!quem) {
    console.error('Uso: npm run cronometro:log -- <começo do e-mail> [AAAA-MM-DD]');
    process.exitCode = 2;
    return;
  }
  const contas = await sql<{ id: string; email: string }>(`select id, email from auth.users where email ilike ${lit(`${quem}%`)}`);
  if (contas.length !== 1) {
    console.error(`${contas.length} contas começam com "${quem}". Use um começo de e-mail que identifique uma só.`);
    process.exitCode = 2;
    return;
  }
  const filtro = dia ? `and (em at time zone 'America/Sao_Paulo')::date = ${lit(dia)}` : `and em > now() - interval '2 days'`;
  const linhas = await sql<{
    quando: string;
    sessao: string;
    materia: string;
    tipo: string;
    seg: number;
    rodando: boolean;
    antes_seg: number | null;
    ms: number | null;
    origem: string | null;
    versao: string | null;
    aparelho: string | null;
  }>(
    `select to_char(em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI:SS') as quando, sessao, materia, tipo, seg, rodando,
            antes_seg, ms, origem, versao, left(aparelho, 60) as aparelho
       from public.cronometro_eventos where user_id = ${lit(contas[0].id)} ${filtro} order by em`,
  );
  if (!linhas.length) {
    console.log('Nenhum evento nesse período (a pessoa abriu o app depois da versão com o registro? a migração 0009 foi aplicada?).');
    return;
  }
  let sessao = '';
  for (const l of linhas) {
    if (l.sessao !== sessao) {
      sessao = l.sessao;
      console.log(`\n=== ${l.materia} · sessão de ${l.sessao} · versão ${l.versao ?? '?'} · ${l.aparelho ?? ''}`);
    }
    const extra =
      l.antes_seg != null ? `  (de ${relogio(l.antes_seg)} para ${relogio(l.seg)}${l.ms != null ? `, ${Math.round(l.ms / 60000)} min` : ''})` : '';
    console.log(`${l.quando}  ${l.tipo.padEnd(15)} ${relogio(l.seg)} ${l.rodando ? '▶' : '⏸'}${extra}${l.origem ? `  ← ${l.origem}` : ''}`);
  }
}

// Sem process.exit logo após o fetch: derruba o Node 24 no Windows.
main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
