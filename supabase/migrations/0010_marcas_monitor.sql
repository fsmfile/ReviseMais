-- O que não é estudo (docs/MONITOR.md, desenho em docs/superpowers/specs/2026-12-08-monitor-fora-do-estudo-design.md).
-- Rode depois de 0006_questoes.sql. Pode rodar mais de uma vez.
--
-- 1) Questão que não é de estudo ("qual o melhor dia para ir a Búzios?"): o Monitor não comenta e ela fica "nao_comentada".
-- 2) Cada ocorrência (questão ou pergunta que não é estudo) vira uma marca da pessoa, para uma punição futura.
--    Só o Monitor (token do dono, pela Management API) lê e grava: RLS ligado e NENHUMA regra para quem usa o app.
--    Contar por pessoa: select user_id, count(*) from public.marcas_monitor group by 1 order by 2 desc;

alter table public.questoes drop constraint if exists questoes_status_check;
alter table public.questoes add constraint questoes_status_check check (status in ('pendente', 'comentada', 'nao_comentada'));

create table if not exists public.marcas_monitor (
  id uuid primary key default gen_random_uuid(),
  -- Some junto com a conta (LGPD).
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Sem chave estrangeira: a marca fica mesmo se a pessoa apagar a questão.
  questao_id uuid not null,
  alvo text not null check (alvo in ('questao', 'pergunta')),
  tipo text not null check (tipo in ('sobre_o_monitor', 'fora_do_estudo', 'tentativa_de_manipular')),
  -- O enunciado ou a pergunta como estava (até 500 caracteres).
  texto text not null,
  -- Uma frase do Monitor para o dono conferir.
  motivo text not null,
  criada_em timestamptz not null default now()
);
create index if not exists marcas_monitor_user_idx on public.marcas_monitor (user_id, criada_em desc);

alter table public.marcas_monitor enable row level security;
revoke all on public.marcas_monitor from anon, authenticated;
