-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9068_autor_do_lancamento.sql — quem lançou o título, para Pagar / Receber
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- O usuário não sabia de onde tinham vindo "HONORÁRIOS" e "INSS/FGTS" em
-- A pagar (13/11/2026): eram lançamentos à mão do login da ContMax. A tela
-- passa a mostrar "lançado por {nome} em {data}". O RLS de `usuario` só deixa
-- cada um ler a própria linha (e o admin, todas), então o nome vem por aqui:
-- só nome e data, só de lançamento de empresa que quem pergunta enxerga.
-- =====================================================================

create or replace function fn_autores_lancamentos(p_ids uuid[])
returns table (lancamento_id uuid, autor text, lancado_em timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.id, u.nome, l.created_at
  from lancamento l
  left join usuario u on u.id = l.criado_por
  where l.id = any (p_ids)
    and pode_consultar()
    and fn_pode_ver_entidade(l.entidade_id);
$$;

revoke all on function fn_autores_lancamentos(uuid[]) from public, anon;
grant execute on function fn_autores_lancamentos(uuid[]) to authenticated;
