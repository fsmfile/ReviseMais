# Uma rodada do Monitor. Quem chama: a "Partida" do dono (Persona\partida\partida.cmd, com a conta pessoal do Claude dele) ou, no modo
# automático, o Agendador de Tarefas do Windows (tarefa "EstudeMais - Monitor", a cada 5 minutos, por agendado.vbs para não abrir janela).
# 1. Checagem barata, sem Claude: exporta só quem está parado sem cadastrar nem editar questão pendente
#    (cadastrou outra no meio? a contagem dessa pessoa recomeça). Questão que falhou espera um tempo; depois de algumas vezes, sai da fila.
#    Os tempos, as tentativas e o tamanho do lote são as regras monitor.* do banco (tela Regras da administração), lidas pelo Node a cada
#    rodada (último valor em monitor/regras.json; sem banco, o padrão do código: 20 min, 1 hora, 3 vezes, 6 por lote). Nada disso passa por aqui.
# 2. Só se saiu lote novo: põe em dia as leis no PC (leis.mjs) e chama o Claude Code como o agente monitor, um por lote (comentar.mjs).
# 3. Este script confere (aplicar --simular); se houver recusa, chama o Claude uma vez para refazer só os recusados; e grava (aplicar).
# Logs em monitor/logs/ (fora do git: dados pessoais). A última checagem fica em monitor/logs/ultima-checagem.txt.
# Tudo o que a rodada chama tem limite de tempo (com-limite.mjs): enquanto uma rodada está presa, o Agendador não começa outra.
#
# Segurança: o texto das questões vem das pessoas. O Claude roda preso (as travas estão no comentar.mjs).
# Quem roda o aplicar é este script. Guia geral: C:\Users\fabio.matos\Documents\Persona\docs\claude-code-sem-ide-agendador.md

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)  # a saída do Node e do Claude é UTF-8; sem isto o log quebra os acentos
$projeto = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $projeto

$logs = Join-Path $projeto 'monitor\logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$lotes = Join-Path $projeto 'monitor\lotes'
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
# A rede da empresa intercepta o TLS: o Node precisa confiar nos certificados do Windows (mesmo truque do rodar.mjs).
$env:NODE_USE_SYSTEM_CA = '1'

# Limites, em segundos. Passou, o com-limite.mjs encerra o programa e o que ele abriu (código 124).
# Medidos nos logs até 29/12/2026: a checagem leva uns 5 s (9 em cada 10, até 10 s) e faz até 5 consultas, de no máximo 30 s cada;
# o aplicar levou de 3 a 26 s; o Claude levou de 1 min a 9 min 15 s. A folga é larga porque ele pesquisa na internet e um lote tem
# várias questões. A soma dos piores casos fica abaixo das 2 h que o Agendador dá à tarefa.
$LIMITE_CHECAGEM = 180
$LIMITE_LEIS = 120               # leva uns 3 s, e só quando uma lei mudou
$LIMITE_APLICAR = 600
$LIMITE_CLAUDE = 2400            # com um lote: 40 min
$LIMITE_CLAUDE_POR_LOTE = 600    # a mais, por lote além do primeiro (três lotes de cada vez)
$LIMITE_CLAUDE_MAXIMO = 3600     # teto: 1 h
$LIMITE_CORRECAO = 1800          # a segunda chamada refaz só os recusados: 30 min

# 1. Checagem
$antes = @(if (Test-Path $lotes) { Get-ChildItem $lotes -Filter *.json | ForEach-Object Name })
$saida = & $node scripts/monitor/com-limite.mjs $LIMITE_CHECAGEM $node scripts/monitor/rodar.mjs exportar --automatico 2>&1 | ForEach-Object { "$_" } | Out-String
$codigo = $LASTEXITCODE
$novos = @(Get-ChildItem $lotes -Filter *.json -ErrorAction SilentlyContinue | Where-Object { $antes -notcontains $_.Name } | Sort-Object Name | ForEach-Object Name)
"$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') (codigo $codigo)`r`n$saida" | Out-File -Encoding utf8 (Join-Path $logs 'ultima-checagem.txt')
$avisosLog = Join-Path $logs ('{0:yyyy-MM-dd}_avisos.log' -f (Get-Date))
if ($codigo -ne 0 -or $saida -match 'DESISTIU') {
  "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') checagem (codigo $codigo)`r`n$saida" | Out-File -Encoding utf8 -Append $avisosLog
}
if (-not $novos.Count) {
  # Um aplicar que parou no meio deixa uma marca em monitor/aplicando/: termina de gravar e de avisar, sem chamar o Claude.
  if ($codigo -eq 0 -and (Test-Path (Join-Path $projeto 'monitor\aplicando\*'))) {
    $s = & $node scripts/monitor/com-limite.mjs $LIMITE_APLICAR $node scripts/monitor/rodar.mjs aplicar --retomar 2>&1 | ForEach-Object { "$_" } | Out-String
    $c = $LASTEXITCODE
    if ("$s".Trim()) { "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') aplicar --retomar (codigo $c)`r`n$s" | Out-File -Encoding utf8 -Append $avisosLog }
  }
  exit 0
}

# 2. Rodada com o Claude, só com os lotes novos
$log = Join-Path $logs ('{0:yyyy-MM-dd_HHmm}.log' -f (Get-Date))
"=== Rodada do Monitor: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`r`n$saida" | Out-File -Encoding utf8 $log

# O Claude Code desde a 2.1.3xx é um programa (claude.exe), não mais o cli.js do Node. Procura a instalação do npm e depois a nativa.
$claude = @(
  (Join-Path $env:APPDATA 'npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe'),
  (Join-Path $env:USERPROFILE '.local\bin\claude.exe')
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $claude) {
  "=== Claude Code não encontrado (nem pelo npm nem pelo instalador nativo)" | Out-File -Encoding utf8 -Append $log
  "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') Claude Code não encontrado; lotes $($novos -join ', ') sem comentário" | Out-File -Encoding utf8 -Append $avisosLog
  exit 1
}

# As leis do Vade no PC, para o agente pesquisar aqui antes de ir à internet. Falhou: segue, com as que já estavam ou com os sites oficiais.
$s = & $node scripts/monitor/com-limite.mjs $LIMITE_LEIS $node scripts/monitor/leis.mjs 2>&1 | ForEach-Object { "$_" } | Out-String
if ($LASTEXITCODE -ne 0) { "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') leis no PC (codigo $LASTEXITCODE)`r`n$s" | Out-File -Encoding utf8 -Append $avisosLog }

function Rodar-Claude([string[]]$pedido, [int]$limite) {
  & $node scripts/monitor/com-limite.mjs $limite $node scripts/monitor/comentar.mjs --programa $claude @pedido *>&1 | ForEach-Object { "$_" } | Out-File -Encoding utf8 -Append $log
  $c = $LASTEXITCODE
  "=== Fim do Claude: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') (codigo $c)" | Out-File -Encoding utf8 -Append $log
  if ($c -eq 124) {
    $recado = "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') o Claude passou do limite de $limite s e foi encerrado (lotes $($novos -join ', ')); o PC confere e grava o que ele deixou pronto"
    $recado | Out-File -Encoding utf8 -Append $log
    $recado | Out-File -Encoding utf8 -Append $avisosLog
  }
  return $c
}
function Aplicar([string[]]$extra) {
  $s = & $node scripts/monitor/com-limite.mjs $LIMITE_APLICAR $node scripts/monitor/rodar.mjs aplicar --todos @extra 2>&1 | ForEach-Object { "$_" } | Out-String
  $c = $LASTEXITCODE
  "=== aplicar --todos $($extra -join ' '): $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') (codigo $c)`r`n$s" | Out-File -Encoding utf8 -Append $log
  if ($c -eq 124) {
    "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') aplicar --todos $($extra -join ' ') passou do limite de $LIMITE_APLICAR s e foi encerrado; veja $log" | Out-File -Encoding utf8 -Append $avisosLog
  }
  # Arquivo estragado, que parou no meio ou pessoa sem aviso: vai também para o arquivo de avisos.
  $problemas = @(($s -split "`r?`n") | Where-Object { $_ -match '^AVISO aplicar:' })
  if ($problemas.Count) { "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') aplicar --todos`r`n$($problemas -join "`r`n")" | Out-File -Encoding utf8 -Append $avisosLog }
  return $s
}

$limite = [math]::Min($LIMITE_CLAUDE_MAXIMO, $LIMITE_CLAUDE + $LIMITE_CLAUDE_POR_LOTE * ($novos.Count - 1))
$codigoClaude = Rodar-Claude @($novos) $limite
# Passou do limite (124): já foi para os avisos; segue para conferir e gravar. A tentativa conta, como em qualquer falha.
if ($codigoClaude -ne 0 -and $codigoClaude -ne 124) {
  "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') Claude saiu com codigo $codigoClaude (login, cota ou instalação); lotes $($novos -join ', ')" | Out-File -Encoding utf8 -Append $avisosLog
}

# 3. Conferir, corrigir uma vez e gravar (o passo 3 e 4 do SKILL.md, feitos por este script)
$comentarios = @($novos | Where-Object { Test-Path (Join-Path $projeto "monitor\comentarios\$_") })
if (-not $comentarios.Count) {
  "=== nenhum arquivo de comentários gravado para estes lotes" | Out-File -Encoding utf8 -Append $log
  exit 0
}
$sim = Aplicar @('--simular')
$recusas = @(($sim -split "`r?`n") | Where-Object { $_ -match '^recusado:' })
if ($recusas.Count -and $codigoClaude -ne 124) {
  # Por arquivo: o motivo da recusa pode ter aspas, que o PowerShell 5.1 não protege ao chamar um programa.
  $arqPedido = Join-Path $logs 'pedido-de-correcao.txt'
  'A conferência recusou estes itens: ' + (($recusas | Select-Object -First 20) -join ' | ') + '. Os lotes estão em monitor/lotes/ (' + ($novos -join ', ') +
    '). Refaça só esses itens e junte no mesmo arquivo de monitor/comentarios/ (o nome do lote), sem mexer nos outros.' | Out-File -Encoding utf8 $arqPedido
  Rodar-Claude @('--pedido', $arqPedido) $LIMITE_CORRECAO | Out-Null
}
Aplicar @() | Out-Null
exit 0
