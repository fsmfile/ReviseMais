# Minhas questões e o Monitor

A pessoa cadastra as questões de simulado que quer entender melhor, escreve o que estudou, e **o Monitor** (como o monitor da faculdade de direito: ajuda, mas não é professor) confere a resposta nas fontes oficiais, comenta o que ela escreveu e guarda o que ela aprendeu num caderno.

**Regra do produto: o app NÃO chama IA.** A IA roda só no computador do dono, em lote, e grava o resultado no banco. O app só mostra. O comentário sempre vem com o aviso "preparado com ajuda de IA e conferido nas fontes oficiais".

O nome do personagem fica numa constante só: `PERSONAGEM` em `src/lib/questoes.ts` (nome e artigo). Os textos do app usam `NOME_MONITOR`, `NOME_MONITOR_CAP` e `DO_MONITOR`. O arquivo do agente (`.claude/agents/monitor.md`) e a skill (`.claude/skills/monitor/SKILL.md`) falam "o Monitor": ao trocar o nome, troque lá também.

## O que a pessoa vê (no app)

- **Minhas questões** (menu; no celular, em "Mais"): lista com o estado de cada uma ("Aguardando o Monitor", "Comentada · nova" até abrir, "Comentada"), filtros e o botão **Cadastrar questão**. O contador no menu mostra quantas comentadas ainda não foram lidas.
- **Formulário:** plano/matéria/assunto (do plano da pessoa, ou matéria escrita), banca e prova (opcionais), enunciado, alternativas A a E (pôr e tirar) ou Certo/Errado, o que marcou (opcional), a resposta certa e "O que você estudou e aprendeu". O rascunho fica no aparelho a cada digitação (`revisemais:rascunho-questao:*`). Dá para editar enquanto estiver pendente; depois de comentada, não.
- **Colar a questão** (topo do formulário novo): a pessoa cola o texto copiado do QConcursos ou de outro site e o app separa enunciado, alternativas, banca, prova, matéria e gabarito só com regras (`src/lib/colarQuestao.ts`, sem IA). Chega também pelo menu Compartilhar do Android (`share_target` no manifest, tratado em `src/main.tsx`) e pelo Atalho do iPhone (`#/questao-nova?texto=...`; passo a passo na própria tela, só no iPhone/iPad). O QConcursos não é lido pelo app: o texto vem da pessoa. Foto/print: a pessoa copia o texto pelo celular (Texto ao Vivo, Lens) e cola; sem OCR no app.
- **Pergunta ao Monitor** (opcional, no formulário): a dúvida que a pessoa ficou, que pode ser sobre outro ponto que apareceu perto da questão (ex.: "isso é injúria ou calúnia?"). Fica em `questoes.pergunta`.
- **Detalhe:** a questão (resposta certa em verde, o que marcou em vermelho se errou), o que ela escreveu e, quando chegar, o comentário do Monitor e a seção **Sua pergunta** com a resposta (se a pergunta é de outro assunto, o Monitor diz isso e por quê, e responde mesmo assim): se a resposta confere com as fontes (ou o aviso de que não bateu / não foi possível fechar), alternativa por alternativa, o que está certo / o que ajustar / o que faltou no texto dela, complemento, parecidas entre as dela, ponto em dúvida e as fontes (com link).
- **Meu caderno:** os aprendizados por matéria, com a origem (Você ou Monitor), a fonte e o link da questão. A pessoa também anota os dela.
- **Aviso no celular** quando o Monitor comenta, pelo mesmo mecanismo de notificação do Mentor de foco. O título é "Monitor" e o texto na voz dele ("Comentei sua questão de <matéria>." ou "Comentei N questões suas."). `scripts/monitor/aviso.ts` monta o conteúdo, que leva `papel: 'monitor'` e `expressao` (`pensando` para uma questão, `surpreso` para várias); o service worker usa os dois para o ícone `/mascote/monitor-<expressao>.png` e o selo `/mascote/badge.png`. Aviso antigo, sem esses campos, continua aparecendo, com o Mentor neutro. Ver `docs/MASCOTE.md`.
  - **Onde a pessoa liga o aviso:** no cartão "Aguardando o Monitor" da questão pendente (`src/components/AvisoDoMonitor.tsx`), que é a tela que abre logo depois de cadastrar. Botão "Avisar neste aparelho" (pede a permissão, inscreve e grava a inscrição na conta); se já está ligado, diz isso; no iPhone fora da Tela de Início, ensina a instalar; bloqueado ou sem suporte, explica. "Ligado" só aparece quando a linha está em `inscricoes_push` **conferida no banco** (`inscricaoNaConta` lê de volta: a função `registrar_inscricao` não grava nada sem conta e não dá erro). Até 18/11/2026 só a tela do Mentor de foco pedia a permissão, e quem só cadastrava questão nunca era avisado.
  - "0 aviso(s) enviado(s)" no `aplicar` quase sempre é a pessoa sem linha em `inscricoes_push`: confira no banco antes de achar que é defeito.
- **O que não é estudo** (desde 08/12/2026; desenho em `docs/superpowers/specs/2026-12-08-monitor-fora-do-estudo-design.md`): o Monitor decide primeiro se a questão e a pergunta são de estudo. Questão que não é ("qual o melhor dia para ir a Búzios?") fica **Não comentada**: o detalhe diz "Isto não parece uma questão de estudo, então o Monitor não comentou.", sem aviso no celular e sem caderno. Pergunta que não é ("qual seu nome?", "quem está respondendo aí?") fica sem resposta, com "Esta pergunta não é sobre estudo, então o Monitor não respondeu.", e o comentário da questão sai normal. Nos dois casos a pessoa ganha uma **marca** (tabela `marcas_monitor`), que ela não vê; o app não diz que houve registro. Pergunta de estudo de outro assunto (usucapião numa questão de prescrição) continua respondida e não marca. Na dúvida, é estudo. A punição ainda não existe: a tabela já permite contar por pessoa.
- **O rosto do Monitor** aparece no comentário, na resposta à pergunta (balão; `surpreso` quando a pergunta é de outro assunto), na lista (questão nova) e na tela de "Sua primeira questão".

## Banco (migrações `0006_questoes.sql` e `0010_marcas_monitor.sql`, já rodadas no projeto `xqojqdxbvndzftpbpdmy`)

Todas com RLS "dono" (`user_id = auth.uid()`); a migração pode rodar mais de uma vez.

| Tabela | Para quê |
| --- | --- |
| `questoes` | A questão, o que marcou, o gabarito informado, o texto da pessoa, a `pergunta` para o Monitor, `status` (`pendente`, `comentada` ou `nao_comentada`), `comentario_monitor` (jsonb, formato em `scripts/monitor/esquema.ts`), `comentada_em`, `lida_em`. |
| `aprendizados` | A "memória": uma ideia curta e exata por linha, com `fonte`, `questoes` (ids das questões a que se liga) e `origem` (`voce` ou `monitor`). |
| `marcas_monitor` | Uma linha por questão ou pergunta que não era estudo: `user_id`, `questao_id` (fica mesmo se a questão for apagada), `alvo` (`questao` ou `pergunta`), `tipo` (`sobre_o_monitor`, `fora_do_estudo`, `tentativa_de_manipular`), `texto` (como estava, até 500 caracteres), `motivo` (do agente) e `criada_em`. **RLS ligado e nenhuma regra:** quem usa o app não lê nem grava; só o Monitor, com o token do dono. Some se a conta for apagada. Contar: `select user_id, count(*) from public.marcas_monitor group by 1`. **Marca injusta:** `npm run monitor:desmarcar -- <id da questão>` apaga as marcas da questão e, se ela ficou não comentada, devolve para a fila (a próxima rodada comenta). Pergunta marcada por engano: a marca some, mas a questão continua sem resposta à pergunta. |
| `inscricoes_push` | A inscrição **completa** de notificação do aparelho (`endpoint`, `p256dh`, `auth`, `app`). O app grava ao inscrever (`src/lib/foco/avisos.ts`). É o que permite mandar aviso **com texto**. |

Sem a tabela (migração não rodada), o app avisa na tela e o resto segue igual.

## Como roda

**Sozinho (fase de testes, poucas pessoas):** a tarefa do Windows "EstudeMais - Monitor" chama `scripts/monitor/agendado.vbs` a cada 5 minutos (sem abrir janela), que chama `agendado.ps1`:

- Checagem barata, sem Claude: `exportar -- --automatico` só exporta quem está há **20 minutos sem cadastrar nem editar** questão pendente (a regra `monitor.ocioso_min`). Se a pessoa cadastra outra no meio, a contagem dela recomeça; quem ainda está cadastrando não segura os outros. Na prática o comentário sai entre 20 e 25 minutos depois da última questão, mais o tempo da rodada.
- Só quando sai lote novo, roda o Claude Code sem janela (`claude -p`), do passo 2 ao 5 da skill, só com esses lotes. Permissões restritas ao que o Monitor usa (o texto das questões vem das pessoas: nada de comando livre).
- Rodada que falha não fica gastando tokens: a questão espera 1 hora para nova tentativa (`monitor.espera_falha_min`) e, depois de 3 (`monitor.tentativas_max`), sai da fila automática (`monitor/automatico.json`) com uma linha `DESISTIU` em `monitor/logs/AAAA-MM-DD_avisos.log`.
- Os 20 minutos, a 1 hora, as 3 tentativas e as 6 questões por lote (`monitor.questoes_por_lote`) são **regras** `monitor.*`: mudam na tela Regras da administração do Tô Advogando, e o Node as lê do banco a cada rodada. O último valor lido fica em `monitor/regras.json`; sem banco (ou antes da migração das regras), vale o último valor e, sem ele, o padrão do código (`scripts/monitor/fila.ts`). Se isso acontecer, a checagem escreve `AVISO regras: usando ...` em `ultima-checagem.txt`. `--ociosos N` e `--por-lote N` na linha de comando vencem a regra.
- Logs: `monitor/logs/AAAA-MM-DD_HHmm.log` (cada rodada com Claude) e `monitor/logs/ultima-checagem.txt` (a checagem mais recente). Só roda com o dono logado no Windows; com o PC desligado, roda quando ele volta.
- Pausar: desabilitar a tarefa no Agendador de Tarefas.

**À mão:** no Claude Code, dentro desta pasta, **`/monitor`** (skill `.claude/skills/monitor/SKILL.md`). É separado da atualização das leis do Advogando. Por baixo:

1. `npm run monitor:exportar` lê as pendentes de todas as pessoas (só leitura) e grava `monitor/lotes/AAAA-MM-DD-HHmm-lote-N.json` (uma pessoa por lote, até 6 questões; `-- --por-lote N` muda; a hora no nome evita que duas rodadas do mesmo dia se sobreponham) e `monitor/pendentes/AAAA-MM-DD-HHmm.json`. Cada lote leva também o caderno da pessoa nessas matérias e as outras questões dela (para apontar parecidas).
2. Agentes `monitor` comentam cada lote em paralelo e gravam `monitor/comentarios/<mesmo nome>.json` (esquema abaixo). Eles só afirmam o que abriram nas fontes oficiais; sem prova, marcam dúvida.
3. `npm run monitor:aplicar -- --todos --simular` valida sem gravar. `npm run monitor:aplicar -- --todos` grava.
4. O resumo para o dono sai da skill.

Os scripts usam o token do Supabase e as chaves de aviso do `.env` do AdvogandoGame (`TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_JWK`), achado em `../../Advogando/AdvogandoGame/.env` ou pela variável `MONITOR_ENV`, e `--use-system-ca` (a rede da empresa intercepta TLS). **Nada imprime chaves.** A pasta `monitor/` está no `.gitignore`: são dados pessoais e nunca vão para o git.

**O token do Supabase (desde 02/12/2026):** `TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO` é o token `estudemais-monitor`, restrito ao projeto EstudeMais e à permissão Database (leitura e escrita), sem validade. Apesar do nome, não tem acesso total. O anterior expirou em 20/11/2026 e, por 12 dias, toda checagem deu `Supabase 401: Invalid access token`. Essa falha não conta tentativa nem gera `DESISTIU`: só aparece em `monitor/logs/AAAA-MM-DD_avisos.log` e em `ultima-checagem.txt`, e as questões novas ficam sem comentário em silêncio. Se voltar o 401, veja `supabase.com/dashboard/account/tokens` e crie outro pelo procedimento de `Persona/EstudeMais/migracao-supabase/LEIA-ME.md` (seção "Criar um token novo"; pasta fora do git).

### O que o `aplicar` faz

- Recusa o item sem fonte, com letra inexistente, com alternativas que contradizem a resposta, quando não confere sem explicar, ou de questão que já não está pendente. Os recusados vão para `monitor/rejeitados/`.
- Item com `fora_do_estudo` (passo 0 do agente): alvo `questao` não leva `comentario` e vira `status = 'nao_comentada'` (sem aviso, sem caderno); alvo `pergunta` só vale se a questão tem pergunta, não leva `resposta_pergunta` e o comentário é gravado com `pergunta_fora_do_estudo: true`. Nos dois, grava a marca em `marcas_monitor`. Questão e marca são gravadas numa instrução só (`scripts/monitor/marcas.ts`): ou as duas, ou nenhuma. Cada marca sai numa linha `MARCA: questão … · pessoa … · alvo · tipo · motivo` (também no `--simular`), e o resumo conta não comentadas e marcas.
- Se a pessoa fez uma pergunta de estudo, recusa o comentário sem `resposta_pergunta`. A resposta exige `relacionada` (true ou false), `resposta` útil e ao menos uma fonte; se `relacionada` é false, exige também `por_que` (o que a questão de fato cobrava e por que não trata do assunto). Sem pergunta, o campo é opcional.
- Grava `comentario_monitor`, `status = 'comentada'` e `comentada_em` (só se ainda estiver pendente).
- Guarda os aprendizados novos (exige `fonte`, até 400 caracteres) e **não repete**: se o texto (sem acento, caixa e pontuação) já existe no caderno da pessoa, só liga à questão. Os `aprendizados_existentes` que o agente apontar também são ligados.
- Manda **um aviso por pessoa** a cada aparelho inscrito (`web-push`, com a chave privada VAPID vinda do campo `d` do JWK). Inscrição que responde 404 ou 410 é apagada. O Service Worker (`public/sw-avisos.js`) mostra o título e o texto e abre a questão ao tocar.

### Esquema da saída dos agentes

Está comentado no topo de `scripts/monitor/esquema.ts` e no `.claude/agents/monitor.md`. Resumo: `{ lote, itens: [{ questao_id, user_id, comentario: { versao: 1, resposta_oficial: { letra, confere: true | false | "duvida", observacao? }, alternativas: [{ letra, correta, explicacao }], sobre_o_que_voce_escreveu: { acertou, ajustar, faltou }, complemento, parecidas: [{ questao_id, motivo }], fontes: [{ referencia, url? }], duvida?, resposta_pergunta?: { relacionada, resposta, por_que?, fontes } }, aprendizados_existentes: [id], aprendizados_novos: [{ texto, fonte, assunto_id? }], fora_do_estudo?: { alvo: "questao" | "pergunta", tipo, motivo } }] }`. Com `fora_do_estudo.alvo = "questao"`, o item não tem `comentario`.

## Custo

Cada questão gasta tokens do dono (pesquisa nas fontes, explicação de cada alternativa). Hoje é grátis para quem testa. **Quando houver venda:** o Monitor deve ser recurso de plano pago ou ter limite semanal (por exemplo, N questões comentadas por semana por pessoa; o `exportar` pode ordenar por pessoa e cortar). A fila já deixa isso simples: basta o `exportar` escolher quem entra.

## LGPD e termos de uso

O texto que a pessoa escreve (enunciado, respostas, o que estudou) é **processado por IA, do lado do autor**, para gerar o comentário. Antes de vender, os termos de uso e a política de privacidade precisam dizer isso com clareza: o que é enviado, que é um serviço de IA, para que serve, por quanto tempo fica guardado e como apagar (a pessoa pode apagar a questão enquanto pendente; o apagamento da conta apaga tudo por `on delete cascade`). Os dados exportados ficam em `monitor/` no PC do dono (fora do git); apague os lotes depois de aplicar (a skill move os aplicados para `monitor/aplicados/`; limpe a pasta de tempos em tempos). Os termos também precisam dizer que **perguntas e questões que não são de estudo ficam registradas** (`marcas_monitor`) e podem levar a limite ou bloqueio do Monitor. Enquanto os termos não existem, só pessoas que o dono conhece devem usar.

## Limites conhecidos

- **Conta do mesmo aparelho:** a inscrição de notificação é uma linha por aparelho (`endpoint`). O app grava pela função `registrar_inscricao` (migração 0006, `security definer`): se outra conta entrar no mesmo aparelho, a linha passa para ela, e o aviso vai para quem está usando o aparelho agora.
- A pessoa pode alterar o próprio `comentario_monitor` direto pela API (a regra "dono" deixa). Não afeta ninguém além dela; se algum dia o comentário virar prova de algo (selo, ranking), proteger com coluna só do servidor.
- O agente pode errar. Por isso o app mostra o aviso de IA, as fontes com link e o estado "não bate com as fontes" / "não foi possível fechar". Não há revisão humana por padrão; vale o dono olhar as questões em que a resposta não bateu (a skill lista).
