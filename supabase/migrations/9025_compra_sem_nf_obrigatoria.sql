-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9025_compra_sem_nf_obrigatoria.sql — NF de entrada deixa de ser exigida
--                                       para confirmar a compra
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- DECISÃO (24/09/2026)
--
-- A tela de nova compra deixou de pedir NF de entrada e itens por teor. A
-- 0002 exigia NF para a compra sair de rascunho (`compra_confirmada_exige_nf`)
-- — sem esta migration, toda confirmação passaria a falhar.
--
-- O que continua:
--   · a coluna `nf_entrada` e seu formato (só dígitos) e a unicidade por
--     empresa — dá para registrar a NF depois, se ela existir;
--   · o título a pagar nasce com a descrição "Compra de ouro — NF s/n".
--
-- O que se perde sem itens por teor: peso, gramas finas e custo por grama
-- fina ficam nulos em vw_compra, a regra R2 (banda de preço contra a
-- cotação) não avalia, e o saldo de ouro/margem da leva não têm peso
-- declarado. Voltar a exigir é recriar a constraint.
-- =====================================================================

alter table compra drop constraint compra_confirmada_exige_nf;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'compra_confirmada_exige_nf') then
    raise exception 'compra_confirmada_exige_nf continua existindo';
  end if;
end $$;
