-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9023_lancamento_manual.sql — regras do lançamento digitado à mão
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Até aqui todo lançamento nascia de uma operação (compra, venda, venda de
-- balcão, transferência). O BPO precisa do resto: aluguel, salário, imposto,
-- tarifa, aporte. A tela de lançamento manual grava direto em `lancamento`
-- (o RLS da 0005 já permite ao operador), e estas regras ficam no banco:
--
--   AO CRIAR
--   · categoria obrigatória — sem ela o título some do DRE (vw_dre faz
--     inner join em categoria);
--   · a categoria tem a mesma natureza do lançamento (despesa não entra em
--     "a receber");
--   · competência é sempre o dia 1 do mês, como fazem os triggers — vw_dre
--     agrupa pelo valor cru;
--   · conta prevista, se houver, é da mesma empresa;
--   · usuário não cria lançamento `automatico`: esse nasce da operação.
--
--   AO ALTERAR
--   · empresa e natureza nunca mudam;
--   · automático não se edita aqui — altera-se na origem;
--   · cancelado não volta nem muda;
--   · com baixa: não cancela, e o valor não fica abaixo do já baixado.
--
-- QUEM É "USUÁRIO"
--
-- As regras valem quando `current_user = 'authenticated'`, isto é, a escrita
-- veio direto do app. Funções e triggers `security definer` (compra, venda,
-- transferência) rodam como o dono e seguem sem trava — são eles que mantêm
-- os lançamentos automáticos. `pg_trigger_depth()` não serviria: fn_transferir
-- é chamada por RPC e escreve com profundidade 1, igual a um insert do app.
-- =====================================================================

create or replace function fn_trg_lancamento_manual()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_cat       record;
  v_quitado   numeric;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  -- ---------------------------------------------------------------- UPDATE
  if tg_op = 'UPDATE' then
    if new.entidade_id <> old.entidade_id or new.natureza <> old.natureza then
      raise exception 'Empresa e natureza de um lançamento não mudam. Cancele e lance de novo.'
        using errcode = 'check_violation';
    end if;

    if old.automatico then
      raise exception 'Lançamento automático não se edita aqui: altere na origem (compra, venda ou transferência).'
        using errcode = 'check_violation';
    end if;

    if old.cancelado then
      raise exception 'Lançamento cancelado não pode ser alterado.'
        using errcode = 'check_violation';
    end if;

    select coalesce(sum(b.valor - b.juros + b.desconto), 0) into v_quitado
    from baixa b where b.lancamento_id = new.id;

    if new.cancelado and v_quitado > 0 then
      raise exception 'Lançamento com baixa de % não pode ser cancelado. Peça à supervisão para estornar a baixa.',
        fn_brl(v_quitado)
        using errcode = 'check_violation';
    end if;

    if new.valor < v_quitado - 0.005 then
      raise exception 'O valor (%) não pode ficar abaixo do que já foi baixado (%).',
        fn_brl(new.valor), fn_brl(v_quitado)
        using errcode = 'check_violation';
    end if;
  end if;

  -- ---------------------------------------------------------------- INSERT
  if tg_op = 'INSERT' and new.automatico then
    raise exception 'Lançamento automático nasce da operação (compra, venda, transferência), não é digitado.'
      using errcode = 'check_violation';
  end if;

  -- ------------------------------------------------ INSERT e UPDATE
  if new.categoria_id is null then
    raise exception 'Informe a categoria: sem ela o lançamento fica fora do DRE.'
      using errcode = 'check_violation';
  end if;

  select natureza, codigo, nome into v_cat from categoria where id = new.categoria_id;
  if v_cat.natureza <> new.natureza then
    raise exception 'A categoria % · % é de %, e o lançamento é a %.',
      v_cat.codigo, v_cat.nome,
      case v_cat.natureza when 'pagar' then 'despesa' else 'receita' end,
      new.natureza
      using errcode = 'check_violation';
  end if;

  if new.conta_prevista_id is not null and not exists (
    select 1 from conta where id = new.conta_prevista_id and entidade_id = new.entidade_id
  ) then
    raise exception 'A conta prevista não é da mesma empresa do lançamento.'
      using errcode = 'check_violation';
  end if;

  new.competencia := date_trunc('month', new.competencia::timestamp)::date;

  return new;
end;
$$;

revoke all on function fn_trg_lancamento_manual() from public;

create trigger lancamento_manual_trg
  before insert or update on lancamento
  for each row execute function fn_trg_lancamento_manual();
