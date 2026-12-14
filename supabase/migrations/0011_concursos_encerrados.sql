-- Concurso encerrado (14/12/2026): a prova passou, o plano sai das abas e vira histórico, com o resultado da prova.
-- Desenho em docs/superpowers/specs/2026-12-14-concurso-encerrado-design.md. Rode depois de 0010. Pode rodar mais de uma vez.
--
-- As revisões que só serviam ao concurso encerrado são apagadas de revisoes (assim a tela Hoje, o calendário
-- assinável e o .ics param de cobrar sem mudar nada neles) e ficam guardadas em planos.revisoes_guardadas, para voltar
-- se a pessoa reabrir o concurso. Estudos, revisões feitas e sessões não mudam.

-- Dia em que a pessoa encerrou. Null = plano em andamento.
alter table public.planos add column if not exists encerrado_em date;

-- O que a pessoa contou da prova (situação, acertos, nota, nota de corte, colocação, por matéria, anotações, arquivo).
-- Formato: ResultadoProva em src/lib/types.ts.
alter table public.planos add column if not exists resultado jsonb;

-- Revisões pendentes tiradas ao encerrar (mesmas colunas de revisoes, sem user_id).
alter table public.planos add column if not exists revisoes_guardadas jsonb;
