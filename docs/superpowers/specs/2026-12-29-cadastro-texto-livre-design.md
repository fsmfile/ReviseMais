# Cadastrar questão num campo só, com o Monitor separando as partes (desenho)

Aprovado pelo dono em 29/12/2026.

## Por quê

Relato de uma usuária ao cadastrar questões à mão:

1. O cronômetro ficava na frente e ela não enxergava os campos.
2. Pôr o enunciado e cada alternativa no seu lugar atrapalhava.

O que se viu nos dados e nas telas de 29/12/2026:

- A barra do cronômetro é fixa por cima do formulário, mesmo pausada. Na pausa longa, o recado do Mentor cobre também o
  topo e só sai quando a pessoa responde. Com a tela baixa (teclado aberto), campos ficam escondidos (390 × 480, simulado).
- O texto parece vir de foto ("aiuizou acão", "trinta djas"). Numa questão, "C." chegou como "≈." e a alternativa C foi
  gravada também dentro do enunciado. O separador por regras (`colarQuestao.ts`) se perde quando uma letra vem errada.
- Defeito do separador: "Assinale a alternativa correta." com "A)" na linha de baixo é lido como "resposta certa: A", e nada
  é separado. É a frase mais comum de prova.
- Numa das questões ela saiu e voltou ao app 5 vezes em um minuto e meio, provavelmente copiando parte por parte.
- Banca e prova foram digitadas de novo em cada uma das 5 questões da mesma prova (uma saiu com erro de digitação).

## Objetivos

- A pessoa escreve ou cola a questão inteira, do jeito dela, e cadastra. Nenhuma formatação é obrigatória.
- O Monitor separa enunciado e alternativas quando o app não reconhece as partes.
- Nada fica por cima dos campos enquanto ela cadastra ou edita uma questão.

## Fora do escopo

- IA dentro do app, leitura de foto no app.
- A janela "Onde você estava?" do Mentor (aparece ao voltar com o cronômetro rodando): continua igual.
- Refazer as questões já comentadas.

## Anti-objetivos

- O Monitor reescrever, resumir ou completar a questão. Ele só separa.
- Perder o que a pessoa escreveu.
- Gravar em silêncio uma separação duvidosa: na dúvida, o app não separa e deixa para o Monitor.

## Abordagens

- **O Monitor separa na rodada (escolhida).** Ele já lê cada questão; separar custa poucos tokens a mais e nenhuma API.
  Limite aceito: quando o app não reconhece as partes, a pessoa só vê a separação junto com o comentário, uns 20 a 30
  minutos depois de parar de cadastrar.
- IA na hora de salvar: mostraria tudo na hora, mas cobra por questão e quebra a regra "o app não chama IA".
- Só melhorar as regras: grátis e imediato, mas continuaria falhando com texto de foto.

## Como fica

### Formulário (novo e edição)

- **Um campo** "Escreva ou cole a questão do seu jeito", no lugar de "Colar a questão", enunciado e alternativas.
  Exemplo no próprio campo: enunciado, `a) …`, `b) …`, `marquei a, certa b`.
- **Botão "+ Alternativa":** põe a próxima letra (`a) `, `b) `… até `e) `) numa linha nova, onde está o cursor.
- **Prévia, na hora:** se o app reconhecer as partes com segurança, mostra o enunciado e as alternativas separadas, com o
  link "Separou errado? Deixe para o Monitor". Se não, avisa que o Monitor vai separar. Os dois casos cadastram.
- **Segurança para separar sozinho:** múltipla escolha só com 4 ou 5 alternativas em ordem, nenhuma vazia, enunciado
  presente e nenhuma linha com cara de letra mal lida dentro de uma alternativa. Certo ou Errado, quando o texto diz ou a
  pessoa escolhe.
- **Respostas:** o que marcou e a certa podem vir no texto, em linha própria ("marquei a, certa b", "gabarito: B"), ou nos
  botões. O toque vale mais que o texto. As duas são opcionais; sem a certa, o Monitor descobre.
- **Matéria, banca e prova:** questão nova já vem com as da última cadastrada (plano e matéria; o assunto não, porque muda
  de questão para questão). O cabeçalho do texto colado vale mais que o repetido; o que a pessoa mexer vale mais que tudo.
- Compartilhar (Android) e Atalho (iPhone) caem no mesmo campo. Se já houver texto, a pessoa escolhe se troca.
- Rascunho guardado no aparelho e questão pendente antiga (com as partes separadas) abrem no campo único, com as
  alternativas escritas em linhas.

### Cronômetro

- Ao cadastrar ou editar questão, a barra vira uma linha no alto da página, rola junto e continua contando e pausando.
- O recado do Mentor espera a pessoa sair dessa tela.
- O menu de baixo some enquanto um campo de texto está em uso.

### Banco

- Coluna nova `questoes.texto_livre` (migração `0013`): o texto como a pessoa escreveu. Nunca é apagado nem mudado pelo
  Monitor. Nula nas questões antigas.
- Questão que espera separação: `texto_livre` preenchido e `alternativas` vazia; `enunciado` guarda o texto inteiro.
- A pessoa grava `texto_livre`; a trava de edição passa a valer para ela também.

### Monitor

- Passo novo, depois de "é estudo?": separar. Devolve `separacao` com formato, enunciado, alternativas, o que marcou e a
  certa (se o texto disser). Pode também corrigir uma separação errada feita pelo app.
- **Sem reescrever.** Só corrige erro evidente de leitura de foto (letra trocada, hífen de quebra de linha). Número nunca
  é corrigido. O `aplicar` recusa a separação se: um pedaço tiver mais de 15% de palavras fora do original (até 3
  palavras, nenhuma); aparecer um número que não está no original; as letras pularem; uma parte sair de ordem ou repetida;
  "não", "exceto", "correta" ou "incorreta" entrar, sair ou trocar; ou um trecho do texto ficar sem lugar. O que não é da
  questão o agente copia em `fora`, que não é gravado.
- Texto sem alternativas: a separação sai sem alternativas e o comentário sai como "dúvida".
- Sem a resposta certa informada, o Monitor grava a que encontrou, e a tela diz que foi ele quem encontrou.
- Se a pessoa editou a questão durante a rodada (o texto ou qualquer outra coisa), nada é gravado e a questão volta para a fila.

### Tela da questão

- Esperando separação: mostra o texto como ela escreveu e diz que o Monitor vai separar.
- Depois: a questão separada, com "Ver o texto que você escreveu".

## Publicação

A ordem importa: migração `0013`, depois a pasta de onde o Monitor roda (`ReviseMais-mascote`), por último o app (o
Monitor antigo comentaria sem separar uma questão do app novo). A 0013 é
compatível com o app de hoje. Rodar a `0012` de novo tira a permissão da coluna nova: rode a `0013` em seguida.
