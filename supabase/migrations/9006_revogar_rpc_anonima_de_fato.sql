-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9006_revogar_rpc_anonima_de_fato.sql — completar o que a 9005 não fez
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- POR QUE A 9005 NÃO BASTOU
--
-- Ela fez `revoke all on function ... from anon`. Retestado contra o projeto:
-- `fn_transferir` continuou executando para chamador anônimo.
--
-- O motivo é uma regra do Postgres fácil de esquecer: função nova recebe
-- `EXECUTE` para **PUBLIC** por padrão, e todo papel — inclusive `anon` — é
-- membro de PUBLIC. Revogar do papel nominal não tira o que veio por PUBLIC.
-- É preciso revogar de PUBLIC e depois conceder de volta, nominalmente, só a
-- quem deve ter.
--
-- (A 9004 funcionou justamente porque revogou de `public` além de `anon`.)
--
-- O QUE FICA
--
--   anon           → sem execute. Fecha o caminho não autenticado.
--   authenticated  → mantém, nominalmente. O front chama fn_avaliar_compra,
--                    fn_conciliar_automatico, fn_acumulado_mes, fn_cotacao e
--                    fn_parametro com usuário logado.
--   service_role   → mantém, para rotina administrativa e Edge Function.
--   postgres       → é o dono, sempre pode.
--
-- CONTINUA VALENDO O AVISO DA 9005: isto fecha o anônimo, não o autenticado
-- não provisionado. Estas funções são `security definer` e ignoram o RLS mesmo
-- para quem não tem linha em `public.usuario`. Enquanto o cadastro público
-- estiver aberto, qualquer um cria conta e chega aqui. Desligar o signup no
-- painel e pôr `pode_operar()` dentro das funções continuam pendentes.
-- =====================================================================

do $$
declare
  v_alvo text[] := array[
    'fn_transferir',
    'fn_conciliar_automatico',
    'fn_avaliar_compra',
    'fn_verificar_levas_sem_apuracao',
    'fn_lacunas_nf',
    'fn_acumulado_mes',
    'fn_cotacao',
    'fn_parametro'
  ];
  f record;
  v_n integer := 0;
begin
  for f in
    select p.oid::regprocedure as assinatura
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = any (v_alvo)
       and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public',        f.assinatura);
    execute format('revoke all on function %s from anon',          f.assinatura);
    execute format('grant execute on function %s to authenticated', f.assinatura);
    execute format('grant execute on function %s to service_role',  f.assinatura);
    v_n := v_n + 1;
  end loop;

  raise notice 'Funções fechadas para anon e mantidas para authenticated: %', v_n;
end $$;

-- A função de promoção de admin é mais restrita ainda: nem `authenticated`
-- executa. Só administração do banco. Reforçado aqui porque a 9004 concedeu
-- nada de volta e um `grant` amplo futuro poderia reabrir.
revoke all on function fn_promover_admins_iniciais() from public;
revoke all on function fn_promover_admins_iniciais() from anon;
revoke all on function fn_promover_admins_iniciais() from authenticated;
