-- Cadastro de questão num campo só (docs/superpowers/specs/2026-12-29-cadastro-texto-livre-design.md). Rode depois da 0012.
-- Pode rodar mais de uma vez.
--
-- ATENÇÃO: se a 0012 rodar de novo, rode esta em seguida. O revoke de lá tira a permissão da coluna nova (o cadastro passa a
-- dar "permission denied") e a trava volta a não olhar o texto_livre.
--
-- texto_livre: a questão como a pessoa escreveu ou colou, inteira. O Monitor nunca muda esta coluna. Nula nas questões de antes.
-- Esperando a separação: texto_livre preenchido e alternativas vazia (o enunciado guarda o texto inteiro até o Monitor separar).
alter table public.questoes add column if not exists texto_livre text;

grant insert (texto_livre) on public.questoes to authenticated;
grant update (texto_livre) on public.questoes to authenticated;

-- A trava da 0012, agora com o texto_livre. Sem security definer de propósito: current_user diz quem está gravando.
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
      new.alternativas, new.marcada, new.gabarito, new.comentario, new.pergunta, new.texto_livre)
     is distinct from
     (old.plano_id, old.disciplina_id, old.assunto_id, old.materia, old.banca, old.prova, old.formato, old.enunciado,
      old.alternativas, old.marcada, old.gabarito, old.comentario, old.pergunta, old.texto_livre)
     and (old.status <> 'pendente' or exists (select 1 from public.pedidos_revisao r where r.questao_id = old.id)) then
    raise exception 'questao_congelada' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
