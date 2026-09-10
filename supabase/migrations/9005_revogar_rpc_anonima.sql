-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9005_revogar_rpc_anonima.sql — tirar da API anônima as funções que escrevem
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- O ACHADO
--
-- Várias funções `security definer` do MVP são alcançáveis por chamador
-- ANÔNIMO via `POST /rest/v1/rpc/<nome>`. Verificado contra o projeto de
-- produção, não deduzido:
--
--   fn_transferir              → devolveu "Conta de origem ou destino não
--                                encontrada" (erro de negócio: o corpo rodou)
--   fn_conciliar_automatico    → devolveu 0, HTTP 200
--   fn_avaliar_compra          → devolveu "Compra ... não encontrada"
--   fn_verificar_levas_sem_apuracao → devolveu 0, HTTP 200
--
-- As três primeiras ESCREVEM: `fn_transferir` cria lançamento e baixa dos dois
-- lados, `fn_conciliar_automatico` cria conciliação, `fn_avaliar_compra` e
-- `fn_verificar_levas_sem_apuracao` inserem alerta. E por serem
-- `security definer` elas rodam como o dono, **passando por cima do RLS** — que
-- é a única coisa que protege os dados deste banco.
--
-- Nada aconteceu até agora só porque o banco está vazio: não há conta, compra
-- nem leva para as funções encontrarem. Com dado real, um chamador anônimo de
-- posse da chave publicável (que vai no bundle, por desenho) poderia mexer no
-- razão.
--
-- Isso é do MVP original, não da migração para produção. Ficava invisível em
-- desenvolvimento local, onde ninguém de fora alcança a porta 54321.
--
-- O QUE ISTO RESOLVE, E O QUE NÃO RESOLVE
--
-- Resolve: o caminho NÃO AUTENTICADO. `anon` deixa de executar essas funções.
-- O front não é afetado — ele só as chama com usuário logado, e `authenticated`
-- mantém o execute.
--
-- NÃO resolve: um usuário logado porém não provisionado. Como estas funções são
-- `security definer`, elas ignoram o RLS mesmo para quem não tem linha em
-- `public.usuario`. Enquanto o cadastro público estiver aberto
-- (`disable_signup: false` neste projeto), qualquer pessoa pode criar conta e
-- chegar até aqui.
--
-- Duas providências pendentes, nesta ordem:
--   1. Desligar o cadastro público no painel (Authentication > Sign In /
--      Providers > Email > Allow new users to sign up).
--   2. Pôr uma verificação de `pode_operar()` dentro das próprias funções, que
--      é o conserto de verdade e restaura a intenção declarada em 0005_rls.sql
--      ("nenhuma policy usa using (true); toda leitura passa por pode_operar").
--      Isso mexe em função da base e merece revisão à parte.
-- =====================================================================

do $$
declare
  v_alvo text[] := array[
    -- escrevem
    'fn_transferir',
    'fn_conciliar_automatico',
    'fn_avaliar_compra',
    'fn_verificar_levas_sem_apuracao',
    -- só leem, mas expõem dado de negócio sem login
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
    execute format('revoke all on function %s from anon', f.assinatura);
    v_n := v_n + 1;
    raise notice 'execute revogado de anon: %', f.assinatura;
  end loop;

  raise notice 'Total de funções fechadas para anon: %', v_n;
end $$;

-- As funções de leitura de papel continuam abertas de propósito: devolvem
-- false/null para quem não está autenticado e não vazam nada.
--   pode_operar() · pode_supervisionar() · is_admin() · fn_papel_atual()
