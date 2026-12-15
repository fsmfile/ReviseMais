-- Protocolo, permissões por coluna, trava de edição e pedido de revisão das questões (administração, parte 3; desenho em
-- AdvogandoGame/docs/superpowers/specs/2026-12-14-administracao-design.md, seção "3. Protocolo, histórico e revisão").
-- Rode depois da 0010 daqui e das 009 e 010 do Tô Advogando. Pode rodar mais de uma vez.
-- Arquivo compartilhado: o original fica em ReviseMais/supabase/migrations/0012_protocolo_revisao.sql e a cópia de teste em
-- AdvogandoGame/tests/sql/estudemais/0012_protocolo_revisao.sql; mude nos dois.
--
-- 1) Toda questão ganha um protocolo EM- (o gerador e o gatilho são da 010 do Tô Advogando, que roda no mesmo banco).
-- 2) A pessoa só grava as 13 colunas do formulário (DadosQuestao em src/lib/questoes.ts) e, no update, também lida_em e
--    atualizada_em. status, comentario_monitor, comentada_em, protocolo, user_id, id e criada_em ficam só para o Monitor.
-- 3) O texto congela: a pessoa só muda as 13 colunas se a questão está pendente e não tem nenhum pedido de revisão.
-- 4) pedidos_revisao: a pessoa lê os dela e não grava nada (só pela RPC pedir_revisao). O limite do dia conta em
--    pedidos_revisao_dia, que não some quando a questão é apagada e que o app nem lê.
-- 5) As regras revisao.* (limite do dia e pedir de novo depois de mantida), pedir_revisao (o app) e o miolo de liberar e manter
--    (rev_liberar e rev_manter: o PC chama agora; a administração, na 3b).

-- Pedidos de revisão de questão negada (alvo 'questao') ou de pergunta negada (alvo 'pergunta'). Criada antes da trava, que lê
-- daqui. Sempre com o user_id do dono da questão: a trava lê esta tabela como a pessoa, pela regra "meus".
create table if not exists public.pedidos_revisao (
  id uuid primary key default gen_random_uuid(),
  questao_id uuid not null references public.questoes on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  alvo text not null check (alvo in ('questao', 'pergunta')),
  pedida_em timestamptz not null default now(),
  -- 'dono': liberação feita pelo dono sem pedido da pessoa (não conta no limite do dia dela).
  pedida_por text not null default 'pessoa' check (pedida_por in ('pessoa', 'dono')),
  situacao text not null default 'pedida' check (situacao in ('pedida', 'liberada', 'mantida')),
  decidida_em timestamptz,
  decidida_por text check (decidida_por in ('dono', 'ia')),
  -- O recado do dono quando mantém a negação.
  recado text check (char_length(recado) <= 300),
  -- Quando o Monitor gravou a resposta da revisão liberada.
  atendida_em timestamptz
);
-- Um pedido aberto por questão e alvo.
create unique index if not exists pedidos_revisao_aberto on public.pedidos_revisao (questao_id, alvo) where situacao = 'pedida';
create index if not exists pedidos_revisao_user_idx on public.pedidos_revisao (user_id, pedida_em desc);

alter table public.pedidos_revisao enable row level security;
revoke all on public.pedidos_revisao from anon, authenticated;
grant select on public.pedidos_revisao to authenticated;
drop policy if exists "meus" on public.pedidos_revisao;
create policy "meus" on public.pedidos_revisao for select to authenticated using (user_id = (select auth.uid()));

-- Quantos pedidos de revisão a pessoa fez em cada dia de Brasília (o limite da regra revisao.pedidos_dia). Fora de
-- pedidos_revisao de propósito: apagar a questão apaga as revisões dela, e a vaga do dia não pode voltar. Só pedir_revisao grava;
-- nada do app lê (RLS ligado, nenhuma regra e nenhuma permissão).
create table if not exists public.pedidos_revisao_dia (
  user_id uuid not null references auth.users on delete cascade,
  dia date not null,
  pedidos int not null default 0 check (pedidos >= 0),
  primary key (user_id, dia)
);
alter table public.pedidos_revisao_dia enable row level security;
revoke all on public.pedidos_revisao_dia from anon, authenticated;

-- Questões: EM-, com o gatilho da 010 (sempre troca o que vier no insert). Só preenche o protocolo que falta.
alter table public.questoes add column if not exists protocolo text;
drop trigger if exists protocolo on public.questoes;
create trigger protocolo before insert on public.questoes
  for each row execute function public.protocolo_ao_inserir('EM');
select public.protocolo_preencher('public.questoes', 'EM');
create unique index if not exists questoes_protocolo on public.questoes (protocolo);
alter table public.questoes alter column protocolo set not null;

-- Permissões por coluna. A regra "dono" (for all) da 0006 continua igual: ela diz QUAIS linhas; isto diz QUAIS colunas.
-- O revoke da tabela também tira os grant por coluna, então o par pode rodar de novo. select e delete ficam como estão.
revoke insert, update on public.questoes from anon, authenticated;
grant insert (plano_id, disciplina_id, assunto_id, materia, banca, prova, formato, enunciado, alternativas, marcada, gabarito,
  comentario, pergunta) on public.questoes to authenticated;
grant update (plano_id, disciplina_id, assunto_id, materia, banca, prova, formato, enunciado, alternativas, marcada, gabarito,
  comentario, pergunta, lida_em, atualizada_em) on public.questoes to authenticated;

-- Trava de edição. Sem security definer de propósito: current_user diz quem está gravando. Só age para quem usa o app
-- (authenticated e anon); o Monitor (Management API, papel postgres) e as funções security definer passam direto.
create or replace function public.questoes_trava()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (new.plano_id, new.disciplina_id, new.assunto_id, new.materia, new.banca, new.prova, new.formato, new.enunciado,
      new.alternativas, new.marcada, new.gabarito, new.comentario, new.pergunta)
     is distinct from
     (old.plano_id, old.disciplina_id, old.assunto_id, old.materia, old.banca, old.prova, old.formato, old.enunciado,
      old.alternativas, old.marcada, old.gabarito, old.comentario, old.pergunta)
     and (old.status <> 'pendente' or exists (select 1 from public.pedidos_revisao r where r.questao_id = old.id)) then
    raise exception 'questao_congelada' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists questoes_trava on public.questoes;
create trigger questoes_trava before update on public.questoes
  for each row execute function public.questoes_trava();

-- As regras da revisão, na tabela da 009 do Tô Advogando (sem ela, este insert falha: rode a 009 antes). Rodar de novo corrige
-- título, explicação e limites, mas não mexe no valor que o dono mudou.
insert into public.adm_regras
  (chave, app, secao, titulo, explicacao, tipo, unidade, valor, minimo, maximo, sem_limite, por_pessoa, custo, visivel_no_app, ordem)
values
  ('revisao.pedidos_dia', 'estudemais', 'Revisão de negadas', 'Pedidos de revisão por pessoa',
   'Quantas revisões de questão ou pergunta negada cada pessoa pode pedir por dia.',
   'numero', 'por dia', '3', 0, 100, true, true, false, false, 150),
  ('revisao.repetir_depois_de_mantida', 'estudemais', 'Revisão de negadas', 'Pedir de novo depois de mantida',
   'Se a pessoa pode pedir outra revisão da mesma questão depois que você manteve a negação.',
   'sim_nao', null, 'false', null, null, false, true, false, true, 160)
on conflict (chave) do update set
  app = excluded.app,
  secao = excluded.secao,
  titulo = excluded.titulo,
  explicacao = excluded.explicacao,
  tipo = excluded.tipo,
  unidade = excluded.unidade,
  minimo = excluded.minimo,
  maximo = excluded.maximo,
  sem_limite = excluded.sem_limite,
  por_pessoa = excluded.por_pessoa,
  custo = excluded.custo,
  visivel_no_app = excluded.visivel_no_app,
  ordem = excluded.ordem;

-- O botão "Pedir revisão" da questão negada (alvo 'questao') ou da pergunta negada (alvo 'pergunta'). Só o app logado chama.
-- Devolve {situacao}: 'invalida', 'nao_negada', 'ja_pedida', 'ja_decidida', 'limite' (com o limite) ou 'pedida'.
create or replace function public.pedir_revisao(p_questao uuid, p_alvo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  eu uuid := auth.uid();
  hoje date := public.adm_hoje();
  q record;
  limite int;
  feitos int;
begin
  -- Sem login, alvo errado, questão que não existe ou de outra pessoa: a mesma resposta (não revela que a questão existe).
  if eu is null or coalesce(p_alvo, '') not in ('questao', 'pergunta')
     or not exists (select 1 from public.questoes where id = p_questao and user_id = eu) then
    return jsonb_build_object('situacao', 'invalida');
  end if;

  -- Um pedido por vez de cada pessoa: sem isto, dois toques (ou duas abas) passam juntos pelas conferências e pelo limite.
  perform pg_advisory_xact_lock(hashtext('revisao:' || eu::text));

  select status, comentario_monitor into q from public.questoes where id = p_questao and user_id = eu;
  if not found then
    return jsonb_build_object('situacao', 'invalida');
  end if;
  if not (case p_alvo
            when 'questao' then q.status = 'nao_comentada'
            else q.status = 'comentada' and coalesce(q.comentario_monitor ->> 'pergunta_fora_do_estudo', '') = 'true'
          end) then
    return jsonb_build_object('situacao', 'nao_negada');
  end if;

  -- Já em revisão: pedida, ou liberada que o Monitor ainda não atendeu.
  if exists (select 1 from public.pedidos_revisao
             where questao_id = p_questao and alvo = p_alvo
               and (situacao = 'pedida' or (situacao = 'liberada' and atendida_em is null))) then
    return jsonb_build_object('situacao', 'ja_pedida');
  end if;

  if exists (select 1 from public.pedidos_revisao where questao_id = p_questao and alvo = p_alvo and situacao = 'mantida')
     and coalesce(public.regra('revisao.repetir_depois_de_mantida', eu) = 'true'::jsonb, false) is false then
    return jsonb_build_object('situacao', 'ja_decidida');
  end if;

  -- O limite conta os pedidos feitos pela pessoa no dia de Brasília, pelo contador do dia: apagar a questão não devolve a vaga,
  -- e os liberados pelo dono sem pedido não contam (a rev_liberar não mexe no contador).
  limite := (public.regra('revisao.pedidos_dia', eu) #>> '{}')::numeric::int;
  if limite is not null then
    feitos := coalesce((select pedidos from public.pedidos_revisao_dia where user_id = eu and dia = hoje), 0);
    if feitos >= limite then
      return jsonb_build_object('situacao', 'limite', 'limite', limite);
    end if;
  end if;

  insert into public.pedidos_revisao (questao_id, user_id, alvo) values (p_questao, eu, p_alvo);
  -- Conta sempre, também sem limite: se o dono puser um limite no meio do dia, os de antes já estão contados.
  insert into public.pedidos_revisao_dia (user_id, dia, pedidos) values (eu, hoje, 1)
    on conflict (user_id, dia) do update set pedidos = public.pedidos_revisao_dia.pedidos + 1;
  return jsonb_build_object('situacao', 'pedida');
end;
$$;
revoke all on function public.pedir_revisao(uuid, text) from public, anon;
grant execute on function public.pedir_revisao(uuid, text) to authenticated;

-- Liberar a questão negada (alvo 'questao') ou a pergunta negada (alvo 'pergunta'), com ou sem pedido da pessoa. Numa transação:
-- a revisão vira (ou nasce) liberada, as marcas daquele alvo saem e, no alvo questao, a questão volta a pendente para o Monitor
-- comentar (o texto continua congelado: a trava vê a revisão). p_por: 'dono' ou 'ia'.
-- Interna: o PC chama como postgres e a 011 (administração, parte 3b) de dentro da adm_liberar.
create or replace function public.rev_liberar(p_questao uuid, p_alvo text, p_por text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  dona uuid;
  q record;
  rev uuid;
  com_pedido boolean;
  apagadas int;
begin
  select user_id into dona from public.questoes where id = p_questao;
  if not found then
    return jsonb_build_object('erro', 'nao_existe');
  end if;
  if coalesce(p_por, '') not in ('dono', 'ia') or coalesce(p_alvo, '') not in ('questao', 'pergunta') then
    return jsonb_build_object('erro', 'invalido');
  end if;

  -- A mesma trava do pedir_revisao (antes de travar a linha da questão, na mesma ordem dele): um pedido da pessoa e a
  -- liberação não passam juntos.
  perform pg_advisory_xact_lock(hashtext('revisao:' || dona::text));
  select id, user_id, protocolo, status, comentario_monitor into q from public.questoes where id = p_questao for update;
  if not found then
    return jsonb_build_object('erro', 'nao_existe');
  end if;

  if not (case p_alvo
            when 'questao' then q.status = 'nao_comentada'
            else q.status = 'comentada' and coalesce(q.comentario_monitor ->> 'pergunta_fora_do_estudo', '') = 'true'
          end) then
    return jsonb_build_object('erro', 'nada_a_liberar');
  end if;
  -- Já liberada e o Monitor ainda não atendeu (a pergunta continua negada até a resposta).
  if exists (select 1 from public.pedidos_revisao
             where questao_id = p_questao and alvo = p_alvo and situacao = 'liberada' and atendida_em is null) then
    return jsonb_build_object('erro', 'nada_a_liberar');
  end if;

  update public.pedidos_revisao set situacao = 'liberada', decidida_em = now(), decidida_por = p_por
   where questao_id = p_questao and alvo = p_alvo and situacao = 'pedida'
  returning id into rev;
  com_pedido := rev is not null;
  if not com_pedido then
    -- Sempre o user_id da dona da questão: a trava de edição lê esta tabela como a pessoa.
    insert into public.pedidos_revisao (questao_id, user_id, alvo, pedida_por, situacao, decidida_em, decidida_por)
    values (p_questao, q.user_id, p_alvo, 'dono', 'liberada', now(), p_por)
    returning id into rev;
  end if;

  delete from public.marcas_monitor where questao_id = p_questao and alvo = p_alvo;
  get diagnostics apagadas = row_count;

  if p_alvo = 'questao' then
    update public.questoes set status = 'pendente', comentada_em = null, atualizada_em = now() where id = p_questao;
  end if;

  return jsonb_build_object('ok', true, 'revisao', rev, 'user_id', q.user_id, 'questao_id', p_questao, 'protocolo', q.protocolo,
                            'alvo', p_alvo, 'com_pedido', com_pedido, 'marcas', apagadas);
end;
$$;
revoke all on function public.rev_liberar(uuid, text, text) from public, anon, authenticated;

-- Manter a negação de um pedido aberto, com um recado opcional para a pessoa (até 300 letras). A questão e as marcas não mudam.
-- p_por: 'dono' ou 'ia'. Interna, como a rev_liberar.
create or replace function public.rev_manter(p_revisao uuid, p_recado text, p_por text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  dona uuid;
  r record;
  texto text := nullif(btrim(coalesce(p_recado, ''), E' \t\r\n'), '');
  prot text;
begin
  select user_id into dona from public.pedidos_revisao where id = p_revisao;
  if not found then
    return jsonb_build_object('erro', 'nao_existe');
  end if;
  if coalesce(p_por, '') not in ('dono', 'ia') then
    return jsonb_build_object('erro', 'invalido');
  end if;

  perform pg_advisory_xact_lock(hashtext('revisao:' || dona::text));
  select id, questao_id, user_id, alvo, situacao into r from public.pedidos_revisao where id = p_revisao for update;
  if not found then
    return jsonb_build_object('erro', 'nao_existe');
  end if;
  if r.situacao <> 'pedida' then
    return jsonb_build_object('erro', 'nao_pedida');
  end if;
  if char_length(texto) > 300 then
    return jsonb_build_object('erro', 'recado_grande');
  end if;

  update public.pedidos_revisao set situacao = 'mantida', decidida_em = now(), decidida_por = p_por, recado = texto
   where id = p_revisao;
  select protocolo into prot from public.questoes where id = r.questao_id;

  return jsonb_build_object('ok', true, 'user_id', r.user_id, 'questao_id', r.questao_id, 'protocolo', prot, 'alvo', r.alvo);
end;
$$;
revoke all on function public.rev_manter(uuid, text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
