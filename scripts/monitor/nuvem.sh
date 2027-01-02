#!/usr/bin/env bash
# Uma rodada do Monitor na nuvem (GitHub Actions, .github/workflows/monitor.yml do repositório AdvogandoGame, que é privado).
# É o mesmo roteiro do agendado.ps1 do PC, sem depender do PC ligado (docs/MONITOR.md, "Na nuvem"):
# 1. Checagem barata, sem Claude: exporta quem está parado há 20 minutos (exportar --automatico). Sem lote novo, termina um
#    aplicar que parou no meio (aplicar --retomar) e sai.
# 2. Só com lote novo: põe as leis do Vade em monitor/leis/ (leis.mjs, com MONITOR_LEIS) e chama o Claude como o agente monitor,
#    um por lote (comentar.mjs, com as travas de sempre).
# 3. Confere (aplicar --simular); se houver recusa, chama o Claude uma vez só para os recusados; e grava (aplicar --todos).
# O estado entre rodadas (monitor/automatico.json, regras.json, aplicando/) vem e volta pelo cache da ação; o resto some com a máquina.
# Sai com 1 quando algo falhou: a ação fica vermelha, o Worker espera uma hora, e a segunda falha seguida avisa o dono.
#
# Chaves (segredos do repositório no GitHub, nunca num arquivo): TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO, VAPID_PUBLIC_KEY,
# VAPID_PRIVATE_JWK e a conta do Claude (CLAUDE_CODE_OAUTH_TOKEN, o plano do dono, ou ANTHROPIC_API_KEY). O Claude roda SEM as chaves
# do Supabase, do aviso e do GitHub no ambiente: o texto das questões é de qualquer pessoa.
# Para testar: NODE_BIN e CLAUDE_BIN trocam os programas.
set -uo pipefail
cd "$(dirname "$0")/../.."

NODE="${NODE_BIN:-node}"
CLAUDE="${CLAUDE_BIN:-claude}"
LOTES=monitor/lotes
mkdir -p monitor/logs "$LOTES"

# Segredo vazio (não cadastrado) não pode chegar ao Claude como "chave": uma ANTHROPIC_API_KEY vazia passaria na frente do login.
[ -n "${ANTHROPIC_API_KEY:-}" ] || unset ANTHROPIC_API_KEY
[ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] || unset CLAUDE_CODE_OAUTH_TOKEN

# Limites, em segundos (os mesmos do agendado.ps1).
LIMITE_CHECAGEM=180
LIMITE_LEIS=120
LIMITE_APLICAR=600
LIMITE_CLAUDE=2400
LIMITE_CLAUDE_POR_LOTE=600
LIMITE_CLAUDE_MAXIMO=3600
LIMITE_CORRECAO=1800

limite() { "$NODE" scripts/monitor/com-limite.mjs "$@" 2>&1; }
rodar() { # rodar <limite> exportar|aplicar [args]
  local s=$1; shift
  limite "$s" "$NODE" scripts/monitor/rodar.mjs "$@"
}
claude() { # claude <limite> <argumentos do comentar.mjs>
  local s=$1; shift
  env -u TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO -u VAPID_PRIVATE_JWK -u AVISO_DONO_SEGREDO -u GITHUB_TOKEN -u GH_TOKEN \
    -u ACTIONS_RUNTIME_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_CACHE_URL -u ACTIONS_RESULTS_URL \
    "$NODE" scripts/monitor/com-limite.mjs "$s" "$NODE" scripts/monitor/comentar.mjs --programa "$CLAUDE" "$@" 2>&1
  local c=$?
  echo "=== Fim do Claude (código $c)"
  return "$c"
}

# 1. Checagem. A contagem de tentativas de antes fica guardada: se o Claude nem abrir (login vencido, cota), ela volta como estava,
#    senão três rodadas sem Claude tirariam todo mundo da fila (DESISTIU) sem nenhum comentário ter sido tentado de verdade.
[ -f monitor/automatico.json ] && cp monitor/automatico.json monitor/automatico.antes.json || rm -f monitor/automatico.antes.json
antes=$(ls "$LOTES" 2>/dev/null | sort)
saida=$(rodar "$LIMITE_CHECAGEM" exportar --automatico)
codigo=$?
[ -n "$saida" ] && printf '%s\n' "$saida"
if [ "$codigo" -ne 0 ]; then
  echo "::error::A checagem da fila falhou (código $codigo)."
  exit 1
fi
mapfile -t novos < <(comm -13 <(printf '%s\n' "$antes") <(ls "$LOTES" | sort) | grep '\.json$')
if [ "${#novos[@]}" -eq 0 ]; then
  if compgen -G 'monitor/aplicando/*' >/dev/null; then
    echo "Nenhum lote novo; terminando um aplicar que parou no meio."
    rodar "$LIMITE_APLICAR" aplicar --retomar || exit 1
  else
    echo "Nenhum lote novo: nada para o Claude."
  fi
  exit 0
fi

# 2. Leis do Vade (falhou: segue com os sites oficiais) e o Claude, só com os lotes novos.
limite "$LIMITE_LEIS" "$NODE" scripts/monitor/leis.mjs || echo "::warning::As leis do Vade não foram postas em monitor/leis/; o Monitor usa os sites oficiais."

s=$((LIMITE_CLAUDE + LIMITE_CLAUDE_POR_LOTE * (${#novos[@]} - 1)))
[ "$s" -gt "$LIMITE_CLAUDE_MAXIMO" ] && s=$LIMITE_CLAUDE_MAXIMO
claude "$s" "${novos[@]}"
codigo_claude=$?
falhou=0
if [ "$codigo_claude" -ne 0 ]; then
  falhou=1
  gravou=0
  for n in "${novos[@]}"; do [ -f "monitor/comentarios/$n" ] && gravou=1; done
  if [ "$codigo_claude" -ne 124 ] && [ "$gravou" -eq 0 ]; then
    echo "::error::O Claude saiu com código $codigo_claude sem gravar nada (login, cota ou instalação); a tentativa não conta."
    if [ -f monitor/automatico.antes.json ]; then mv monitor/automatico.antes.json monitor/automatico.json; else rm -f monitor/automatico.json; fi
    exit 1
  fi
  [ "$codigo_claude" -eq 124 ] && echo "::warning::O Claude passou do limite de $s s; conferindo e gravando o que ele já deixou pronto."
fi
rm -f monitor/automatico.antes.json

# 3. Conferir, corrigir uma vez e gravar (os passos 3 e 4 do SKILL.md).
comentarios=()
for n in "${novos[@]}"; do [ -f "monitor/comentarios/$n" ] && comentarios+=("$n"); done
if [ "${#comentarios[@]}" -eq 0 ]; then
  echo "::warning::Nenhum arquivo de comentários gravado para estes lotes."
  exit "$falhou"
fi
sim=$(rodar "$LIMITE_APLICAR" aplicar --todos --simular)
printf '%s\n' "$sim"
mapfile -t recusas < <(grep '^recusado:' <<<"$sim" | head -20)
if [ "${#recusas[@]}" -gt 0 ] && [ "$codigo_claude" -ne 124 ]; then
  lista=$(IFS=,; echo "${novos[*]}")
  rec=$(printf '%s | ' "${recusas[@]}"); rec=${rec% | }
  printf 'A conferência recusou estes itens: %s. Os lotes estão em monitor/lotes/ (%s). Refaça só esses itens e junte no mesmo arquivo de monitor/comentarios/ (o nome do lote), sem mexer nos outros.\n' \
    "$rec" "${lista//,/, }" > monitor/logs/pedido-de-correcao.txt
  claude "$LIMITE_CORRECAO" --pedido monitor/logs/pedido-de-correcao.txt
fi
r=$(rodar "$LIMITE_APLICAR" aplicar --todos); ca=$?
printf '%s\n' "$r"
[ "$ca" -ne 0 ] && falhou=1
grep -q '^AVISO aplicar:' <<<"$r" && echo "::warning::O aplicar deixou avisos (veja acima)."
exit "$falhou"
