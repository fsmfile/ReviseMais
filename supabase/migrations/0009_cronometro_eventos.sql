-- Registro do cronômetro (relato de 02/12/2026: "zerou o tempo do cronômetro, ela nem lembra o tempo que estava").
-- O app anota cada mudança no cronômetro (começou, pausou, continuou, saiu e voltou ao app, tempo tirado pelo
-- mentor ou pelo Advogando, tempo devolvido, salvou) e envia para cá (src/lib/cronometroServidor.ts).
-- Serve para o dono conferir uma reclamação sem depender da memória da pessoa:
--   select em at time zone 'America/Sao_Paulo', tipo, seg, antes_seg, ms, origem, rodando
--   from public.cronometro_eventos where user_id = '<id>' order by em;
-- Sem esta tabela o app funciona igual: os eventos esperam numa fila no aparelho (até 1000) e sobem depois.
create table if not exists public.cronometro_eventos (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Sessão do cronômetro: o iniciadoEm dele (ISO), igual em todos os eventos da mesma sessão.
  sessao text not null,
  materia text,
  em timestamptz not null,
  tipo text not null,
  -- Relógio depois do evento (s) e se ficou contando.
  seg integer not null,
  rodando boolean not null,
  -- Desconto e devolução: relógio antes (s), quanto saiu ou voltou de fato e quanto foi pedido (ms).
  antes_seg integer,
  ms bigint,
  pedido_ms bigint,
  origem text,
  -- Devolução: id do desconto devolvido.
  ref uuid,
  aparelho text,
  versao text,
  recebido_em timestamptz not null default now()
);
create index if not exists cronometro_eventos_user_idx on public.cronometro_eventos (user_id, em desc);

-- Cada pessoa só grava e lê o que é seu (o dono lê tudo pelo painel ou pela API de gestão).
alter table public.cronometro_eventos enable row level security;
drop policy if exists "dono" on public.cronometro_eventos;
create policy "dono" on public.cronometro_eventos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
