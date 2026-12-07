-- 9083: as 6 compras enviadas e a remessa nº 1 foram marcadas com o nome digitado
-- "MINERAL TRADING" (Outra empresa). Agora a empresa está cadastrada em Clientes
-- (Mineral Trading Ltda, CNPJ 65282841000184): liga as compras e a remessa ao cadastro
-- para valer a cor. Não muda `enviado` nem o conteúdo da remessa; a trava da 9080
-- (compra_em_remessa) é desligada só dentro desta transação.
alter table compra disable trigger compra_em_remessa;

update compra
   set comprador_id = (select id from cliente where documento = '65282841000184'),
       comprador_nome = null
 where comprador_id is null
   and upper(comprador_nome) = 'MINERAL TRADING'
   and exists (select 1 from cliente where documento = '65282841000184');

update remessa
   set comprador_id = (select id from cliente where documento = '65282841000184'),
       comprador_nome = null
 where comprador_id is null
   and upper(comprador_nome) = 'MINERAL TRADING'
   and exists (select 1 from cliente where documento = '65282841000184');

alter table compra enable trigger compra_em_remessa;
