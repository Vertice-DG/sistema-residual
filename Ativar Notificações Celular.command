#!/bin/zsh
# Ativa somente as notificações do Supabase da Residual, sem publicar outros arquivos.
cd "$(dirname "$0")" || exit 1
node scripts/activate-mobile-push.mjs
result=$?
if [[ -t 0 ]]; then
  read -k 1 "?Pressione qualquer tecla para fechar..."
fi
exit $result
