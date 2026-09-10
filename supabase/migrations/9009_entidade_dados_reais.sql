-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9009_entidade_dados_reais.sql — tirar os dados de dentro de `observacao`
--
-- Faixa 9000–9999: território do cliente.
-- Fonte: consulta ao CNPJ 44.439.352/0001-13, 10/09/2026.
-- =====================================================================
--
-- A 9002 gravou tudo concatenado em `observacao` porque não havia coluna. A
-- 9008 criou as colunas; aqui os dados vão para o lugar certo e `observacao`
-- volta a ser o que sempre deveria ter sido: anotação operacional que a equipe
-- escreve, não depósito de cadastro.
--
-- ⚠ `nome` continua 'Dex Gold'. Ver o comentário longo na 9002: é chave de
-- busca literal em seed, smoke tests e useEntidade, e trocá-lo faria o seletor
-- do cabeçalho cair na pessoa física do sócio.
-- =====================================================================

update entidade
   set razao_social         = 'Dex Gold Comercio de Joias LTDA',
       inscricoes_estaduais = array['024/0574281', '096/3889788'],
       cnae                 = '47.83-1-01',
       email                = 'dex@dex.com.br',
       telefone             = '51999207733',   -- só dígitos, como `documento`
       logradouro           = 'Avenida Farroupilha',
       numero               = '4201',
       complemento          = 'Casa 46',
       bairro               = 'Marechal Rondon',
       cidade               = 'Canoas',
       uf                   = 'RS',
       cep                  = '92020475',      -- só dígitos
       dados_receita        = jsonb_build_object(
         'data_abertura',        '2021-12-01',
         'porte',                'Empresa de Pequeno Porte',
         'natureza_juridica',    'Sociedade Empresária Limitada',
         'capital_social',       5000.00,
         'situacao_cadastral',   'Ativa',
         'data_situacao',        '2021-12-01',
         'tipo_estabelecimento', 'Matriz',
         'opcao_mei',            false,
         'opcao_simples',        true,
         'data_opcao_simples',   '2021-12-01',
         'cnae_descricao',       'Comércio varejista de artigos de joalheria',
         'socio_administrador',  'Gabriel Valter Oliveira Ocampo',
         'fonte',                'Receita Federal, consulta de 2026-09-10'
       ),
       -- Os dados saíram daqui. O texto antigo continua recuperável no git e no
       -- corpo da 9002.
       observacao           = null
 where tipo = 'pj'
   and nome = 'Dex Gold';

-- Asserção: se a linha não foi encontrada, a migration falha e não entra no
-- histórico, em vez de passar silenciosamente sem ter feito nada.
do $$
declare v_ok integer;
begin
  select count(*) into v_ok
    from entidade
   where tipo = 'pj' and nome = 'Dex Gold'
     and razao_social = 'Dex Gold Comercio de Joias LTDA'
     and documento = '44439352000113'
     and regime = 'simples'
     and observacao is null;

  if v_ok <> 1 then
    raise exception
      'Esperava 1 linha da Dex Gold atualizada, encontrei %. Confira se `nome` ainda é ''Dex Gold''.',
      v_ok;
  end if;
end $$;
