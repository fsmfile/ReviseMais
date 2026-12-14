# Concurso encerrado: histórico da prova em vez de excluir (14/12/2026)

## Por quê

Pedido do dono: quando a prova passa, a única saída era **Excluir plano**, que apaga estudos e revisões (só as sessões do
cronômetro sobravam, sem vínculo). Perdia-se a história: quanto a pessoa estudou para aquele concurso e como se saiu.
A ideia é **encerrar** o concurso, guardar o histórico e, ao encerrar, perguntar sobre a prova.

## O que a pessoa vê

- **Quando a prova passa** (data da prova anterior a hoje e plano aberto): o Mentor pergunta na Hoje ("Já fez? Posso
  encerrar o concurso…", com "Agora não" que cala por 7 dias) e o plano mostra uma faixa com **Encerrar concurso**. O botão
  também fica em **Editar plano**, e o "Excluir plano" passa a sugerir encerrar.
- **Formulário** (tudo opcional, editável depois, porque o resultado costuma sair semanas depois): data da prova, como foi
  (Aguardando o resultado / Passei / Não passei / Não fiz a prova; rótulos em primeira pessoa para não supor o gênero),
  questões e acertos (com a % na hora), nota final, nota de corte, colocação, acertos por matéria (as matérias do plano),
  arquivo da prova ou do gabarito (PDF ou foto) e anotações ("o que funcionou, o que faria diferente").
- **Encerrado**: o plano sai das abas e das listas de escolha (cronômetro, questões, Advogando, Comparar, sugestões de
  mesclagem, etiquetas de "outro edital"); continua nos filtros que olham o passado (Tempo, Evolução, Painel) com
  "(encerrado)". O plano ainda abre (pelo histórico), com faixa "Concurso encerrado" + **Reabrir**, sem "Estudei" nem
  cronômetro nos assuntos.
- **Concursos encerrados** (`#/concursos`, menu lateral e "Mais", só aparece quando há algum): um cartão por concurso, do
  mais recente para o mais antigo, com a situação, o placar (acertos, nota × corte, colocação), **como você estudou**
  (tempo de preparação, horas no cronômetro, dias de estudo, % do edital estudado, revisões feitas e % no prazo, média de
  acertos), a frase "na prova você foi melhor em X e teve mais dificuldade em Y" e, por matéria, tempo × edital estudado ×
  acertos estudando × acertos na prova. Ações: Preencher/Editar resultado, Ver prova/gabarito, Abrir o plano, Reabrir,
  Excluir (de vez).

## Regras

- "Como você estudou" conta só o que aconteceu **até o dia da prova** (ou do encerramento, sem data). Estudo e revisão
  feitos num assunto mesclado de outro plano contam (é o mesmo conteúdo); "estudado" vale também via outro plano.
- **Revisões ao encerrar**: param as que só serviam ao concurso. Continuam as de assuntos que servem a um plano ativo:
  no mesmo grupo mesclado de um assunto ativo, ou fonte do "estudado via" de um assunto ativo (`assuntosEmUso`). Na Hoje,
  essas aparecem com a etiqueta e o link do plano ativo.
- As que param são **apagadas de `revisoes`** e guardadas em `planos.revisoes_guardadas`. Motivo: assim Hoje, Painel,
  calendário assinável (função SQL), .ics e Mentor param de cobrar sem mudar nenhum deles. Grava o plano antes de apagar.
- **Reabrir** devolve as guardadas cujo assunto e estudo ainda existem e cujo grupo não ganhou revisão pendente nova.
- Se a pessoa estuda no plano ativo um assunto que vinha "via" um concurso encerrado, o ciclo de lá deixa de servir e é
  guardado também (`registrarEstudo`).
- Painel em "Todos os planos": constância e acertos continuam contando o passado; cobertura do edital, progresso por plano,
  acertos por disciplina e próxima prova olham só os concursos em andamento.

## Abordagens consideradas

1. **Marcar o plano e filtrar nas telas** (revisões ficam no banco): exigiria mexer em toda tela que lista revisões e na
   função SQL do calendário. Descartada.
2. **Apagar e guardar as revisões no plano** (escolhida): uma mudança só, todas as telas e o calendário já obedecem.
3. **Tabela própria de resultados**: mais uma tabela para carregar e migrar, sem ganho; o resultado cabe num `jsonb` do plano.

## Dados

Migração `0011_concursos_encerrados.sql` (aplicada em 14/12/2026): `planos.encerrado_em date`, `planos.resultado jsonb`
(`ResultadoProva` em `src/lib/types.ts`), `planos.revisoes_guardadas jsonb`. O arquivo da prova vai para o bucket
`editais` em `<user>/<plano>-prova.<ext>` (apaga o anterior antes, porque não há regra de update no armazenamento).
Sem a 0011 no banco, o app esconde o encerrar (`encerramentoDisponivel`).

## Código

`src/lib/concursos.ts` (lógica pura, testes em `concursos.test.ts`), ações `encerrarPlano`, `reabrirPlano` e
`enviarArquivoProva` em `src/lib/store.tsx`, `src/components/EncerrarConcurso.tsx`, `src/components/AvisoProvaPassou.tsx`,
`src/pages/Concursos.tsx`. Roteiro de captura: `npm run navegar -- concurso`.

## Para depois

- **Conferir o gabarito automaticamente**: colar as próprias respostas e o gabarito oficial e o app contar os acertos (por
  matéria, com a faixa de questões de cada uma), tratando anuladas conforme a banca.
- Comparar concursos entre si (evolução de uma prova para a outra).
