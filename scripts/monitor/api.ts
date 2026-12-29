// Acesso ao Supabase pela Management API, só do lado do dono (nunca vai para o app).
// Precisa de TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO no ambiente (arquivo .env do AdvogandoGame:
// rode com `node --use-system-ca --env-file=<esse .env>`; a rede da empresa intercepta o TLS).
// Nada aqui imprime chaves ou tokens.
export const PROJETO = 'xqojqdxbvndzftpbpdmy';

/** Uma consulta não espera mais que isto: sem limite, uma conexão que não responde prende a rodada, e o Agendador não começa outra. */
export const LIMITE_MS = 30_000;

export async function sql<T = Record<string, unknown>>(consulta: string, limiteMs = LIMITE_MS): Promise<T[]> {
  const token = process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO;
  if (!token) throw new Error('Falta TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO (use --env-file apontando para o .env do AdvogandoGame).');
  let r: Response;
  let corpo: string;
  try {
    r = await fetch(`https://api.supabase.com/v1/projects/${PROJETO}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: consulta }),
      signal: AbortSignal.timeout(limiteMs), // vale também para a leitura do corpo
    });
    corpo = await r.text();
  } catch (e) {
    if ((e as { name?: unknown } | null)?.name !== 'TimeoutError') throw e;
    const s = String(limiteMs / 1000).replace('.', ',');
    throw new Error(`O Supabase não respondeu em ${s} s (rede parada ou serviço lento). Rode de novo; na rodada automática, a próxima tenta sozinha.`);
  }
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${corpo.slice(0, 400)}`);
  return JSON.parse(corpo) as T[];
}

/** Escreve um valor como literal SQL seguro (texto, json ou nulo). */
export const lit = (v: unknown): string => (v == null ? 'null' : `'${String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/'/g, "''")}'`);
