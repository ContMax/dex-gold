#!/usr/bin/env bash
# Roda os dois testes de fumaça no Postgres do Supabase local (psql do container).
# smoke.sql tem um caso que termina em ERRO de propósito (CASO 3 — bloqueio).
set -u
CONTAINER=$(docker ps --filter "name=supabase_db_" --format '{{.Names}}' | head -1)
[ -z "$CONTAINER" ] && { echo "Supabase não está rodando (npx supabase start)"; exit 1; }
PSQL="docker exec -i $CONTAINER psql -U postgres -d postgres -v ON_ERROR_STOP=0"
echo "### smoke.sql"; $PSQL < supabase/tests/smoke.sql
echo; echo "### smoke_financeiro.sql"; $PSQL < supabase/tests/smoke_financeiro.sql
