-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9028_entidade_socio_majoritario.sql — a PF dona de cada CNPJ
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Cada pessoa física cadastrada em `entidade` é a sócia majoritária — a
-- "dona" — de um CNPJ do grupo. Até aqui isso não estava em lugar nenhum:
-- Gabriel aparecia só como texto em `dados_receita.socio_administrador` da
-- Dex Gold, e Laura em nada.
--
-- A coluna fica na PJ (`socio_majoritario_id` → a PF), e não na PF, porque
-- "majoritário" é um só por empresa — a regra que o esquema consegue garantir
-- sem trigger. Uma PF dona de mais de um CNPJ continua possível.
--
-- Uso imediato: com uma PF selecionada, o cabeçalho veste a marca da empresa
-- dela (src/client/marca.ts) — Laura na faixa rosa da L'Femme, Gabriel na
-- grafite da VO Joias.
--
-- Nada aqui mexe em lançamento, saldo ou RLS: as entidades continuam sem se
-- conversar. O vínculo é cadastral.
-- =====================================================================

alter table entidade
  add column if not exists socio_majoritario_id uuid references entidade (id);

comment on column entidade.socio_majoritario_id is
  'PJ: a pessoa física sócia majoritária (a "dona" do CNPJ). Nulo em PF.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'entidade_socio_so_pj') then
    alter table entidade
      add constraint entidade_socio_so_pj
      check (socio_majoritario_id is null or tipo = 'pj');
  end if;
end $$;

create index if not exists entidade_socio_majoritario_idx
  on entidade (socio_majoritario_id)
  where socio_majoritario_id is not null;

-- O `check` não enxerga a outra linha: quem garante que o sócio é PF é o trigger.
-- Também barra transformar em PJ uma PF que já é sócia de alguém.
create or replace function fn_trg_entidade_socio_pf()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.socio_majoritario_id is not null and not exists (
    select 1 from entidade s where s.id = new.socio_majoritario_id and s.tipo = 'pf'
  ) then
    raise exception 'O sócio majoritário precisa ser uma pessoa física cadastrada.'
      using errcode = 'check_violation';
  end if;

  if new.tipo <> 'pf' and exists (
    select 1 from entidade e where e.socio_majoritario_id = new.id
  ) then
    raise exception '% é sócio majoritário de uma empresa e precisa continuar pessoa física.', new.nome
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function fn_trg_entidade_socio_pf() from public;

drop trigger if exists entidade_socio_pf_trg on entidade;
create trigger entidade_socio_pf_trg
  before insert or update of socio_majoritario_id, tipo on entidade
  for each row execute function fn_trg_entidade_socio_pf();

-- ------------------------------------------------------------ dados reais
-- Por documento, não por nome: `nome` é texto livre editável na tela.
update entidade pj
   set socio_majoritario_id = pf.id
  from entidade pf
 where pj.tipo = 'pj' and pj.documento = '44439352000113'          -- Dex Gold
   and pf.tipo = 'pf' and pf.nome = 'Gabriel Valter Oliveira Ocampo';  -- CPF ainda nulo

update entidade pj
   set socio_majoritario_id = pf.id
  from entidade pf
 where pj.tipo = 'pj' and pj.documento = '54589103000168'          -- L'Femme
   and pf.tipo = 'pf' and pf.documento = '82478449072';            -- Laura dos Santos Feltrin

-- Asserção: sem os dois vínculos, a migration falha e não entra no histórico.
do $$
declare v_ok integer;
begin
  select count(*) into v_ok
    from entidade pj
    join entidade pf on pf.id = pj.socio_majoritario_id
   where (pj.documento = '44439352000113' and pf.nome = 'Gabriel Valter Oliveira Ocampo')
      or (pj.documento = '54589103000168' and pf.documento = '82478449072');

  if v_ok <> 2 then
    raise exception 'Esperava 2 vínculos de sócio majoritário, encontrei %.', v_ok;
  end if;
end $$;
