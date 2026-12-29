# EstudeMais (repositório ReviseMais) — instruções para o Claude

App (PWA) **EstudeMais** (antigo ReviseMais) de estudos para concursos jurídicos: React + TypeScript + Vite, Supabase (login/dados), publicado na Vercel
(projeto `estudemais`, antes `revisemaisconcursos`; endereço atual https://estudemais-wheat.vercel.app; o antigo revisemaisconcursos.vercel.app pode continuar ativo) a partir do ramo **`main`** deste repositório.
Textos da interface e do código em português do Brasil. O nome exibido é "EstudeMais" (ícone: M em destaque com selo "+");
as chaves internas (`revisemais:*` no localStorage, UIDs do calendário) continuam com o nome antigo para não perder dados.

## Publicação

- A Vercel publica o ramo `main`. Todo trabalho concluído deve ser enviado ao `main` (e ao `claude/revisemais-inicial`,
  que acompanha o `main`): `git push origin HEAD:main HEAD:claude/revisemais-inicial`.
- Push só de documentação **não publica** (desde 03/12/2026): o `ignoreCommand` do `vercel.json` roda
  `scripts/vercel-pular-build.mjs`, que compara com o commit da última publicação do ramo e cancela o build quando só mudou
  `docs/` ou `.md` fora de `src/`, `public/` e `api/`; push só de `scripts/monitor/` (ou do próprio `scripts/vercel-pular-build.mjs`)
  também não publica, pois rodam só no PC ou na Vercel, nunca no app. Motivo: todo build vira versão nova e o app instalado recarrega a
  página sozinho de quem está estudando. Na Vercel essa publicação aparece como "Canceled" e o site fica na versão anterior;
  o texto vai junto no próximo push com código. Para publicar mesmo assim: "Redeploy" no painel, desmarcando
  "Use project's Ignore Build Step".
- O rodapé do app mostra a versão publicada (commit). Se o usuário relatar comportamento antigo, peça a versão do rodapé
  e compare com o último commit do `main` antes de investigar o código.
- Atenção: na primeira importação a Vercel tinha criado uma cópia do projeto (`fsmfile/revisemaisconcursos`) e publicava
  dela; o projeto foi religado a este repositório. Não atualize a cópia.

## Supabase (troca de projeto em 13/11/2026)

- Projeto atual: `xqojqdxbvndzftpbpdmy` (organização EleveSystem), com as migrações 0001 a 0005. Endereço e chave pública
  em `.env.production` e no `api/calendario.ts`.
- O projeto antigo `haknwtvxvlgxagfvzkny` só é **lido**: na primeira entrada de cada pessoa, `src/lib/migracaoAntiga.ts`
  confere o e-mail e a senha lá, cria a conta no novo com a mesma senha e traz os dados dela (planos, matérias, assuntos,
  estudos, revisões, sessões, calendário, modo integrado, progresso do Advogando e PDFs). O `user_id` muda; os ids das
  linhas e o token do calendário continuam. **Não apague o projeto antigo** até todos terem entrado e a conferência ser
  feita pelo script `../migracao-supabase/migrar.mjs` (fora do repositório; ver o LEIA-ME de lá).
- O projeto novo cria a conta sem confirmação de e-mail (necessário para essa troca). Os e-mails de "esqueci a senha" usam
  o servidor padrão do Supabase, que só entrega para membros da organização.
- `VITE_MANUTENCAO=1` no build mostra só a tela de manutenção (`src/pages/Manutencao.tsx`), sem falar com o banco.

## Comandos

- `npm test` — testes (lógica + **todos os editais de referência**). Precisa passar antes de qualquer commit.
- `npx tsc -b` — checagem de tipos. `npm run build` — build de produção.
- `npm run edital -- arquivo.pdf` — mostra como o leitor interpreta um edital (cargos, disciplinas, nº de assuntos).

- `npm run navegar` — abre o app num navegador sem janela (Edge/Chrome instalado), com dados de exemplo em modo local, e fotografa
  cada tela em celular (390), tablet (820) e PC (1440) em `capturas/`; o `relatorio.txt` acusa rolagem para o lado e erros de
  console. `-- hoje,plano` limita as telas; `-- --escuro` usa o tema escuro. **Rode antes de entregar mudança de tela.**

## Nova senha e link vencido (15/12/2026)

A administração gera link de nova senha (`redirect_to` = este app). `src/lib/linkDeSenha.ts` (**arquivo compartilhado**: igual a `src/link-de-senha.ts` do Tô Advogando; mude nos dois; puro) lê o `#` antes de o Supabase limpar; `backend.ts` guarda só o marcador de aba `sessionStorage['nova-senha']` (nunca o token). Tela: `src/pages/NovaSenha.tsx` (lógica em `novaSenha.ts`); link vencido: aviso no login ou no alto do app. Conferência: `py scripts/conferir-nova-senha.py` (porta 5391).

## Visual e navegação

- Celular e tablet (até 1023px): marca + planos no topo e **barra inferior** (Hoje, Painel, Estudar, Tempo, Mais).
  PC (1024px ou mais): **menu fixo na lateral** com tudo à vista. A troca é feita em `Estrutura` (`src/App.tsx`, `useTelaLarga`).
- `src/repaginacao.css` é carregado depois de `src/styles.css` e prevalece: estilo novo entra nele.
- Ícones são SVG (`src/components/Icone.tsx`), não emojis, para ficarem iguais em todo aparelho.
- Hierarquia dos botões: uma ação principal por cartão (cheio), a secundária em contorno claro, o resto como texto (`.fantasma`).

## Memória de editais — procedimento obrigatório a cada edital novo

O usuário vai enviar editais de formatos diferentes. Cada um deve virar parte permanente da memória do leitor
(`editais/`), para o app aprender a ler mais formatos sem desaprender os anteriores:

1. **Analisar:** `npm run edital -- <pdf>` e comparar com o PDF (leia as páginas do conteúdo programático).
   Veja se o recorte começa/termina no lugar certo, se os cargos aparecem, se as disciplinas e os assuntos batem.
2. **Guardar:** `npm run edital -- <pdf> --salvar <orgao-ano-banca>` (ex.: `tjsp-2026-vunesp`).
3. **Documentar o formato** em `editais/<id>/meta.json` (`formato`: onde fica o conteúdo, cabeçalhos, como os cargos
   e as disciplinas aparecem, numeração, armadilhas) e em `conferido` registrar, **conferido à mão contra o PDF**, o
   nº de assuntos de cada disciplina de ao menos um cargo (priorize os cargos jurídicos). Acrescente uma linha na
   tabela de `editais/README.md`. Registre também `nomeSugerido` (nome do plano que o app deve sugerir: sigla do órgão + ano,
   ou + programa quando não há cargo; ver `src/lib/identificacao.ts`) e `dataProva` (YYYY-MM-DD conferida no PDF, ou null
   se o edital não informa).
4. **Melhorar o leitor** (`src/lib/editalParser.ts`) até o novo edital sair correto. Prefira regras gerais a casos
   específicos de um órgão. Se um caso típico estiver faltando, acrescente um teste pequeno em `src/lib/logica.test.ts`.
5. **Não quebrar os anteriores:** `npm test`. Se o `esperado.json` de um edital antigo mudou, confira se a mudança é
   uma melhoria (nunca pode piorar um `conferido`). Sendo melhoria: `npm run edital -- --id <id> --atualizar`.
   Por fim, `npm run edital -- --id <novo> --atualizar` para gravar o resultado final do edital novo.
6. **Testar no app** (Playwright, tela de celular 390px) importando o PDF por “+ Novo plano”, e depois commit + push.

Os PDFs recebidos ficam fora do repositório; guarde só o `texto.txt` extraído.

Formatos de banca ainda sem edital real estão **simulados** em `src/lib/formatos.test.ts` (Cebraspe, Vunesp, FCC).
Quando chegar um edital real dessas bancas, ele tem prioridade: se divergir da simulação, ajuste a simulação.
Para comparar o resultado novo com o guardado de um edital antigo, liste as diferenças por cargo antes de rodar `--atualizar`.

## Ponte com o Advogando

O EstudeMais e o Advogando (repositório `fsmfile/AdvogandoGame`, simulador de advogado, https://toadvogando.com.br/, antes advogandogame.fsmfile.workers.dev)
se completam sem virar um app só. O documento completo é o `docs/ECOSSISTEMA.md` do Advogando. Aqui:

- `src/lib/advogando.ts`: catálogo dos casos, ligação assunto → casos, links de ida e volta, "comprovado" (registro com
  observação começando por `Advogando ·`, a partir de 60%) e o foco do plano (casos que viram os próximos clientes de lá).
- `src/lib/advogando-catalogo.json`: cópia do catálogo (o app busca a versão publicada em `<advogando>/catalogo.json`).
  Para atualizar, no repositório do Advogando: `npx vite-node scripts/gerar-catalogo.ts -- --saida <este repo>/src/lib/advogando-catalogo.json`.
- `src/pages/Advogando.tsx` (rota `#/advogando?...`): recebe o resultado do caso e registra no assunto.
- `src/components/Advogando.tsx`: "⚖ Provar no escritório" (Hoje), chip de clientes e selo (Plano), "Estudado × comprovado" (Painel).
- Para testar os dois juntos no computador: `VITE_ADVOGANDO_URL=http://localhost:<porta do Advogando>/ npm run dev`.
- No Windows, com `core.autocrlf=true`, os testes dos editais falham por causa do fim de linha (CRLF) dos `texto.txt`.
  Use `git config core.autocrlf false` e baixe os editais de novo.

## Vade Mecum

O Vade Mecum do Tô Advogando aparece dentro do EstudeMais, no endereço do EstudeMais (rota `#/vade`, menu "Vade Mecum").
Plano: `docs/superpowers/plans/2026-12-14-vade-nativo-no-estudemais.md` do repositório do Tô Advogando.

- `vercel.json` (`rewrites`): só quatro caminhos vão para `https://toadvogando.com.br/`: `/vade-mecum/so-vade`, `/vade-mecum/sw.js`,
  `/vade-mecum/assets/:p*` e `/vade-mecum/vade/:p*` (conferido em 14/12/2026: são os únicos pedidos que a página faz). O resto do
  Tô Advogando não fica exposto aqui, e `headers` põe `X-Robots-Tag: noindex` em `/vade-mecum/*`. **Se a página do Vade passar a pedir
  outro caminho** (ícone, manifest, fonte, `mascote/`), acrescente a regra, senão dá 404 aqui. A janela interna abre
  `./vade-mecum/so-vade?anfitriao=estudemais#/vade` (sem `.html`: um redirecionamento atravessaria o repasse).
- `vite.config.ts`: no `npm run dev`, `/vade-mecum/*` vai para `VITE_VADE_DEV` (padrão `http://localhost:5331`, o `npm run dev` do
  Tô Advogando) sem o prefixo. O `workbox.navigateFallbackDenylist` impede o service worker de servir o `index.html` do app em
  `/vade-mecum/`; não há `runtimeCaching` (o Vade tem o próprio service worker). Confira no `dist/sw.js` depois do build.
- `src/lib/vade.ts`: `temDireito` (o item só aparece com plano que tenha disciplina jurídica; lista de palavras `PALAVRAS_JURIDICAS`,
  fácil de aumentar), `editalParaVade` (só nomes de plano, disciplina e assunto dos planos jurídicos) e a leitura segura das mensagens.
  `EditalDoAnfitriao` deve ser igual a `src/vade/edital.ts` do Tô Advogando.
- `src/pages/VadeMecum.tsx`: a janela nasce na primeira visita e fica viva (escondida) fora de `#/vade`. Fala por `postMessage` só
  com a mesma origem: recebe `vade:pronto`, `vade:titulo`, `vade:no-inicio`; manda `vade:edital` ao ficar pronto e quando os planos
  mudam. Sem `vade:pronto` em 15 s: "O Vade Mecum não respondeu agora" e "Tentar de novo".
  No `onLoad` da janela olha o `contentDocument` (mesmo endereço): se a página não é o Vade (título diferente de "Vade Mecum" ou sem
  `#app`: a página de erro do repasse), o aviso aparece na hora. Até o `vade:pronto` a janela fica invisível (montada). Com o cronômetro
  ligado, a janela perde a altura da barra fixa (`--vade-cronometro`, medida ali), para não cobrir o rodapé do Vade.
- **Teste local completo** (o que a Vercel faria): é preciso o build do Tô Advogando em `vite preview`. Em `npm run dev` puro a página
  pede `/src/so-vade.ts` e dá 404 pelo proxy. No Tô Advogando: `npm run build` (com `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`
  do projeto `xqojq…` como variáveis do processo) e `npx vite preview --port 5361 --strictPort`. Aqui: `npm run build` e
  `VITE_VADE_DEV=http://localhost:5361 npx vite preview --port 5371 --strictPort` (o `preview` usa o mesmo `server.proxy`). Sem login
  é preciso construir em modo local (`VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite build --outDir <pasta>`; use `--outDir` no
  `preview`).

## Mentor de foco (cobrança opcional)

A pessoa escolhe se quer ser cobrada e por quem: Ninguém, Parceiro (😄, fala depois de 12 min fora), Exigente (🧐, 6 min)
ou Linha-dura (😤, 3 min). Pausas curtas (água, café) passam sem comentário. A tela é a rota `#/foco` (menu › Mentor de foco).

- `src/lib/foco/falas.ts`: as falas. **O app não usa IA**: cada fala junta abertura + recado + lembrete (revisões de hoje,
  cliente do Advogando, tempo de hoje) + fecho, por nível, sem repetir as últimas 60 escolhas. Ao escrever fala nova:
  trate por "você" (sem gênero), não acuse de algo que o app não sabe (no navegador ele só sabe que a pessoa SAIU do app)
  e cuide da concordância com a matéria ("Direito Civil" é masculino). O teste `foco.test.ts` pega {variável} sem valor.
- `src/lib/foco/mentor.ts`: níveis, configuração, saídas registradas e placar. `src/components/Mentor.tsx`: percebe a saída
  e a volta (evento `visibilitychange`; a saída fica gravada, então funciona mesmo se o celular fechar a página), pergunta
  "onde você estava?", desconta do cronômetro o que não era estudo (mostrando o relógio antes e depois, com "Devolver") e
  lembra das pausas longas. A tela do celular apagar também é "sair do app": por isso a opção "Estudando (fora do app ou
  com a tela apagada)". O desconto mede só o tempo em que o relógio contou (registro do cronômetro, abaixo).
- Pausa para almoço (11h às 15h) e janta (18h às 22h) aparecem na tela do cronômetro só nesses horários; durante elas o
  mentor fica quieto (`cronometro.pausarParaRefeicao`).
- **Recado no celular com o app fechado** (`src/lib/foco/avisos.ts`, `public/sw-avisos.js`): usa o **mesmo servidor de
  avisos do Advogando** (Worker da Cloudflare, a cada minuto). Ao sair com o cronômetro rodando, numa pausa (antes da
  pausa longa) ou na refeição, o app guarda o recado no cache `estudemais-recados` e grava em `chamados_socio`
  (`app: 'estudemais'`, `avisar_em` = saída + tolerância, ou fim da pausa/refeição). O Worker manda só o toque, e o
  service worker mostra o recado. Ao voltar antes, tudo é apagado. O Worker não chama se a pessoa está no Advogando.
  A inscrição usa a **chave pública VAPID do Advogando** (`CHAVE_PUBLICA`; inscrição com outra chave é refeita).
  Sem inscrição (navegador sem push), o aviso sai do próprio app, só no computador. iPhone: só com o app na Tela de Início.
  Sites não escolhem o som; a vibração é a do ecossistema (`[90, 70, 90, 70, 260]`, a mesma do Advogando).
  Teste de navegador: o modo anônimo recusa a inscrição; use `launchPersistentContext`. A primeira inscrição leva uns 5 s.
- `src/lib/foco/sensor.ts`: **preparado para o app de loja**. Se existir `window.EstudeMaisNativo.usosEntre(inicio, fim)`,
  o mentor diz o app exato (Instagram, WhatsApp...) e não pergunta. Android: UsageStatsManager (permissão "Acesso ao uso";
  a Play Store exige declarar que o app é de foco/bem-estar). iPhone: Screen Time API (FamilyControls + DeviceActivity):
  a Apple não entrega o nome do app ao código, mas permite saber quando a pessoa passou do limite nos apps que ela marcou e
  bloquear esses apps durante o estudo.

## Modo integrado com o Advogando (conta única, um cobrador)

Detalhes e passo a passo do dono: `docs/ECOSSISTEMA.md` no repositório do Advogando. Resumo:

- A pessoa **escolhe** ligar os dois apps (convite no Mentor de foco e depois de registrar um resultado do escritório).
  Ligados, o Advogando usa **este** projeto Supabase (tabelas dele em `supabase/migrations/0004_advogando.sql`) e as
  tabelas compartilhadas `ecossistema`, `atividade` e `cobrancas` (`0005_ecossistema.sql`).
- `src/lib/ecossistema.ts`: escolha e rigor compartilhados, resumo de cada app para o outro, presença a cada minuto,
  cobranças registradas. Com os apps ligados, o cobrador é **o Sócio** (mesmo rigor nos dois), a saída passada no
  Advogando é reconhecida e não cobrada, e a saída já cobrada lá não é cobrada de novo.
- Sem conta, sem as tabelas ou com os apps desligados, nada muda. Sem as tabelas, o app para de consultar até reabrir.
- **A conta é lida a cada chamada, nunca guardada.** A pessoa pode sair e entrar com outra sem fechar o app
  (`aoTrocarConta`, ligado ao `onAuthStateChange`). Guardar o id da primeira conta fez a conta nova ler a linha da
  anterior e ter as gravações recusadas (403), e a escolha "voltava desmarcada" (13/11/2026, num iPhone).
- Escolha (ligar, rigor) que o servidor recusa **volta ao que estava e a tela avisa** (`NAO_SALVOU`). Leitura que
  começou antes de uma escolha é descartada (`versao`), para não desfazer a escolha.
- Teste de navegador sem Supabase: `window.__ECO_TESTE__ = true` (via `addInitScript`) usa `localStorage`
  (`revisemais:eco-teste`) para simular o Advogando.
- **Tempo em dobro:** ir para o Advogando pelos botões daqui pausa o cronômetro (`pausarParaOEscritorio`); se ele rodou
  durante o atendimento, o registro do resultado desconta o tempo que já entrou pela sessão do escritório. Só desconta o
  que o relógio contou com o EstudeMais fora da tela no período do caso (pelo registro do cronômetro); sem registro, não
  desconta. Antes tirava o caso inteiro sempre que o relógio estava rodando e zerava quem começou a estudar depois do caso.

## Registro do cronômetro (02/12/2026)

Relatos de uma usuária: "ao salvar e voltar está inconsistente" (30/11) e "zerou o tempo do cronômetro, ela nem lembra o
tempo que estava; continuou com a matéria e o 'desde 12:06'" (02/12). Só o desconto (do Mentor ou do Advogando) muda o
tempo sem mudar o "desde"; ele levava o relógio a zero sem rastro. Regra desde então: **o cronômetro nunca perde tempo
sem a pessoa ver, e tudo que mexe nele fica registrado e pode ser desfeito até salvar.**

- `src/lib/diarioCronometro.ts`: o registro (`diario` dentro do estado do cronômetro): começou, pausou, continuou (com a
  origem do toque), resumo, refeição, saiu e voltou ao app (inclui a tela apagar), descontou (antes, depois, quem pediu),
  devolveu, salvou, descartou. `tempoRodando` mede quanto o relógio contou num intervalo (opcional: só fora da tela).
- `src/lib/cronometro.ts`: toda mudança relê o estado guardado antes de gravar (`fresco`: outra janela pode ter mudado; a
  cópia velha por cima apagaria tempo). `descontar(ms, origem)` devolve o id; `devolver(id)` devolve uma vez só.
  Janela à vista marca presença (`revisemais:cronometro-visto`): a saída de uma janela não conta o tempo em outra.
- Tela Estudar: desconto ativo fica sempre à vista com "Devolver"; "Registro deste cronômetro" (recolhido) lista tudo.
- **No banco:** `src/lib/cronometroServidor.ts` envia cada evento para `cronometro_eventos` (migração `0009`), com fila no
  aparelho (até 1000) enquanto não houver conta, rede ou tabela. Para conferir uma reclamação:
  `npm run cronometro:log -- <começo do e-mail> [AAAA-MM-DD]` (precisa do token do Supabase válido).
- Teste de navegador: Python Playwright (msedge) no app em modo local, preparando `revisemais:cronometro` com `diario` e
  `revisemais:mentor-estado` com `saiuEm`; recarregar a página dispara o "onde você estava?".

## Revisões a fazer e assuntos repetidos (18/11/2026)

Pedido de uma usuária: atraso do mesmo assunto não se acumula e revisar num plano vale nos outros.

- **Um item por assunto** (ou grupo mesclado) nas revisões a fazer, com "sem revisar há N dias": `src/lib/revisoes.ts`
  (`revisoesAFazer`, `contarAFazer`). Hoje, Painel, título da aba e Mentor contam assuntos, não marcos vencidos.
- **Revisar resolve o assunto** (`planoDeConclusao`, aplicado em `acoes.concluirRevisao` por todos os caminhos): as outras
  pendentes já vencidas são apagadas e, se a revisão foi feita com atraso, as seguintes recontam a partir do dia feito.
  "Adiar para amanhã" adia o assunto inteiro (`adiarRevisoes`).
- **Assuntos mesclados** (migração `0007`): `assuntos.mesclado_em` aponta para a raiz do grupo; estudos e revisões ficam
  no assunto onde aconteceram e `src/lib/indices.ts` (`useIndices`) faz qualquer membro enxergar o grupo. Sugestões, mesclar,
  separar e apagar sem perder o ciclo: `src/lib/mesclagem.ts`. "Não são iguais" fica em `assuntos_distintos` (tabela opcional).
  Telas: `#/repetidos` (menu Ferramentas), "Mesclar com…"/"Desfazer mesclagem" no menu do assunto e, na Hoje, o Mentor
  pergunta (`AvisoRepetidos`, texto de `falaDaSugestao`): "Sim, juntar" mescla na hora, "Não" grava que não são iguais.
- Só vira sugestão o grupo com dois ou mais assuntos estudados (revisões duplicadas); nomes parecidos ou um contido no outro.
- Agenda da Hoje, gráfico de 14 dias do Painel e o .ics baixado mostram uma revisão por grupo por dia (`umaPorGrupoPorDia`).
  O calendário assinável faz o mesmo com a coluna `grupo` da função SQL `revisoes_calendario` (migração 0008).
- Roteiros de captura: `npm run navegar -- hoje-revisei,mesclar`.

## Concursos encerrados (14/12/2026)

A prova passou: em vez de excluir, a pessoa **encerra** o concurso e o histórico fica guardado, com o resultado da prova.
Desenho completo em `docs/superpowers/specs/2026-12-14-concurso-encerrado-design.md`.

- Migração `0011` (aplicada): `planos.encerrado_em`, `planos.resultado` (jsonb, `ResultadoProva`) e `planos.revisoes_guardadas`.
- Encerrar apaga de `revisoes` as pendentes que só serviam ao concurso e guarda no plano (voltam ao reabrir). Continuam as
  de assuntos que servem a um plano ativo (grupo mesclado ou "estudado via"): `assuntosEmUso` em `src/lib/concursos.ts`.
- Plano encerrado sai das abas e das listas de escolha; use `planosAtivos(dados.planos)` em toda lista nova de planos
  (e `planosParaFiltro` nos filtros que olham o passado). `useDados().correlacoes` já vem sem os encerrados;
  `correlacoesTodas` (com eles) serve ao "estudado via" (`useIndices`).
- Telas: `#/concursos` (`src/pages/Concursos.tsx`), formulário `EncerrarConcurso`, pergunta do Mentor na Hoje
  (`AvisoProvaPassou`, "Agora não" = 7 dias em `revisemais:encerrar-depois`). Roteiro: `npm run navegar -- concurso`.

## Minhas questões e o Monitor

Cadastro de questões de simulado com o que a pessoa estudou; o **Monitor** (agentes de IA, rodados pelo dono no PC, em lote) comenta
e alimenta o "Meu caderno". **O app não chama IA.** Tudo em `docs/MONITOR.md`: tabelas (`0006_questoes.sql`, `0010_marcas_monitor.sql`,
`0012_protocolo_revisao.sql` e `0013_texto_livre.sql`; a 0012: protocolo `EM-`, permissões por coluna, trava de edição e `pedidos_revisao` da revisão de negadas;
**arquivo compartilhado** com `AdvogandoGame/tests/sql/estudemais/0012_protocolo_revisao.sql`, mude nos dois; roda depois da 009 e da 010
do Tô Advogando; **se ela rodar de novo, rode a 0013 em seguida**, senão cadastrar questão dá "permission denied"), telas
(`src/pages/Questoes.tsx`, `Questao.tsx`, `QuestaoForm.tsx`), lógica (`src/lib/questoes.ts`, `questoesStore.ts`), scripts do dono
(`scripts/monitor/`, `npm run monitor:exportar`, `monitor:aplicar` e `monitor:desmarcar`, que lista as revisões pedidas e libera a questão
ou a pergunta negada), agente e comando `/monitor` (`.claude/`). O nome do personagem
fica na constante `PERSONAGEM` de `src/lib/questoes.ts`. A pasta `monitor/` (dados pessoais) nunca vai para o git.
**Cadastro num campo só (29/12/2026):** a pessoa escreve a questão inteira (`questoes.texto_livre`, que o Monitor nunca muda). O app separa
enunciado e alternativas só quando tem certeza (`src/lib/textoLivre.ts`); na dúvida grava `alternativas` vazia e o Monitor separa ao comentar
(`scripts/monitor/separacao.ts` confere que ele não reescreveu). O que a tela mostra e o que é gravado saem de `interpretar`
(`src/lib/rascunhoQuestao.ts`). Nada pode ficar por cima dos campos: `py scripts/conferir-cadastro.py` (porta 5393) depois de mexer em
cronômetro, Mentor, menu ou formulário.
`npm run navegar -- --sessao=<arquivo> --hash=#/questoes` navega logado de verdade com uma sessão de conta de teste.

## Mascote (Mentor, Monitor e Sócio com rosto)

Um robozinho, só o rosto, igual nos dois apps (aprovado pelo dono em 17/11/2026). Quem fala com a pessoa fala com ele:
recados do Mentor, comentário e resposta do Monitor, pausa (rosto sonolento) e todas as notificações (título = nome de quem
fala, ícone = `/mascote/<papel>-<expressao>.png`, selo = `/mascote/badge.png`; no iPhone o sistema mostra sempre o ícone do app).
O desenho fica em `src/lib/mascote/rosto.ts`, **arquivo compartilhado**: igual a `src/mascote/rosto.ts` do Advogando; mude nos dois.
Expressão por situação: `src/lib/mascote/expressoes.ts`. Componentes `Rosto` e `Fala`. Imagens: `npm run mascote`. Tudo em `docs/MASCOTE.md`.
Confirmações pequenas ("salvo") ficam sem rosto.
**O mascote fica só dentro do app e nas notificações.** O ícone e o logotipo do app (`public/icon*.{svg,png}`, `apple-touch-icon.png`,
`theme_color` `#1f3a5f`) continuam sendo a marca "M" com selo "+"; não troque pelo mascote (pedido do dono em 18/11/2026).
