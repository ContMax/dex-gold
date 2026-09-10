-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0005_rls.sql — Row Level Security
-- =====================================================================
-- Ferramenta interna com três papéis: operador, supervisor, admin.
-- Não é multi-tenant — todo mundo aqui é da Contmax e enxerga a operação
-- inteira. O que muda por papel é o que se pode ESCREVER, e o que é
-- irreversível fica com a supervisão.
--
-- Regra de ouro: nenhuma policy `using (true)`. Toda leitura passa por
-- pode_operar(), que exige usuário cadastrado e ativo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Liga RLS em tudo. Sem exceção — tabela nova sem policy fica inacessível,
-- que é o comportamento seguro.
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'entidade','usuario','parametro','teor','cotacao',
    'pessoa','atendimento','atendimento_midia','compra','compra_item','documento',
    'leva','lote','importacao_apuracao','contraparte','venda','venda_nota',
    'apuracao','apuracao_historico',
    'conta','categoria','centro_custo','lancamento','baixa','transferencia',
    'importacao_extrato','extrato_item','conciliacao','alerta'
  ]
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Nota: usar ENABLE, não FORCE. Com FORCE, o próprio dono da tabela também
-- passa por RLS — e aí os triggers SECURITY DEFINER que escrevem em `alerta`
-- e `apuracao_historico` deixariam de funcionar, já que essas tabelas não têm
-- (e não devem ter) policy de INSERT para usuário nenhum.

-- ---------------------------------------------------------------------
-- Leitura: todo usuário ativo lê tudo
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'entidade','parametro','teor','cotacao',
    'pessoa','atendimento','atendimento_midia','compra','compra_item','documento',
    'leva','lote','importacao_apuracao','contraparte','venda','venda_nota',
    'apuracao','apuracao_historico',
    'conta','categoria','centro_custo','lancamento','baixa','transferencia',
    'importacao_extrato','extrato_item','conciliacao','alerta'
  ]
  loop
    execute format(
      'create policy %I on %I for select to authenticated using (pode_operar())',
      t || '_sel', t);
  end loop;
end $$;

-- `usuario` é a exceção: cada um lê o próprio registro; admin lê todos.
create policy usuario_sel on usuario
  for select to authenticated
  using (id = auth.uid() or is_admin());

create policy usuario_ins on usuario
  for insert to authenticated with check (is_admin());

create policy usuario_upd on usuario
  for update to authenticated using (is_admin()) with check (is_admin());

create policy usuario_del on usuario
  for delete to authenticated using (is_admin());

-- ---------------------------------------------------------------------
-- Escrita do dia a dia — operador
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'pessoa','atendimento','atendimento_midia','compra','compra_item','documento',
    'leva','lote','venda','venda_nota',
    'lancamento','baixa','conciliacao','cotacao','transferencia'
  ]
  loop
    execute format(
      'create policy %I on %I for insert to authenticated with check (pode_operar())',
      t || '_ins', t);
    execute format(
      'create policy %I on %I for update to authenticated using (pode_operar()) with check (pode_operar())',
      t || '_upd', t);
    -- Apagar é sempre da supervisão. Cancelamento no dia a dia é mudança de
    -- situação com motivo, não DELETE.
    execute format(
      'create policy %I on %I for delete to authenticated using (pode_supervisionar())',
      t || '_del', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Apuração e importações — só supervisão
-- ---------------------------------------------------------------------
-- A apuração é a base de reconhecimento de receita e vem de um arquivo de
-- terceiro. Quem escreve aqui é a supervisão, e o histórico registra
-- qualquer alteração posterior.

do $$
declare t text;
begin
  foreach t in array array[
    'importacao_apuracao','apuracao','importacao_extrato','extrato_item','contraparte'
  ]
  loop
    execute format(
      'create policy %I on %I for insert to authenticated with check (pode_supervisionar())',
      t || '_ins', t);
    execute format(
      'create policy %I on %I for update to authenticated using (pode_supervisionar()) with check (pode_supervisionar())',
      t || '_upd', t);
    execute format(
      'create policy %I on %I for delete to authenticated using (is_admin())',
      t || '_del', t);
  end loop;
end $$;

-- Histórico de apuração é imutável: escrito só pelo trigger (SECURITY DEFINER),
-- nunca por usuário. Sem policy de insert/update/delete — leitura apenas.

-- ---------------------------------------------------------------------
-- Cadastros estruturais — admin
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['entidade','parametro','teor','categoria','centro_custo','conta']
  loop
    execute format(
      'create policy %I on %I for insert to authenticated with check (is_admin())',
      t || '_ins_admin', t);
    execute format(
      'create policy %I on %I for update to authenticated using (is_admin()) with check (is_admin())',
      t || '_upd_admin', t);
    execute format(
      'create policy %I on %I for delete to authenticated using (is_admin())',
      t || '_del_admin', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Alertas
-- ---------------------------------------------------------------------
-- Alertas nascem de triggers SECURITY DEFINER. Usuário não cria nem apaga:
-- só trata, e tratar exige escrever a tratativa (constraint na tabela).

create policy alerta_upd on alerta
  for update to authenticated
  using (pode_operar())
  with check (pode_operar());

-- Sem policy de INSERT e DELETE: nem operador nem supervisor apagam alerta.
-- Limpeza, se um dia for necessária, é migration.

-- ---------------------------------------------------------------------
-- Storage — dossiê e mídias do WhatsApp
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('dossie', 'dossie', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('atendimento', 'atendimento', false)
on conflict (id) do nothing;

create policy dossie_sel on storage.objects
  for select to authenticated
  using (bucket_id in ('dossie', 'atendimento') and pode_operar());

create policy dossie_ins on storage.objects
  for insert to authenticated
  with check (bucket_id in ('dossie', 'atendimento') and pode_operar());

create policy dossie_del on storage.objects
  for delete to authenticated
  using (bucket_id in ('dossie', 'atendimento') and pode_supervisionar());
