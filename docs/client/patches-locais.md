# Patches locais — arquivos da base editados neste repo

Editar arquivo da base dentro de um repo de cliente **é permitido**, e às vezes inevitável. O
que não pode é ser invisível: no merge seguinte do `upstream`, é esta tabela que se lê para
saber o que reaplicar e o que já pode ser descartado.

Território do cliente (onde escrever é livre, e nada precisa ser registrado):
`src/client/**` · `public/client/**` · `supabase/migrations/9*` ·
`supabase/seed/client_*.sql` · `supabase/tests/client_*.sql` · `.env`

Tudo o mais é da base e entra aqui.

> ⚠ Enquanto a Fase 4 não acontecer, este repo **inteiro** ainda é uma cópia pré-white-label:
> não existe `upstream` configurado, não existe `src/client/`, e as migrations não estão
> divididas. A tabela abaixo registra o que já diverge da base publicada em
> `ContMax/administra360`, para que o merge da Fase 4 saiba o que encontrar.

| Arquivo | Motivo | Data | Ainda necessário? |
|---|---|---|---|
| `src/integrations/supabase/client.ts` | Trazer da base a correção que faz a configuração ausente **falhar alto** em build de produção, em vez de cair em silêncio no stack local. O conteúdo é **idêntico** ao da base — foi copiado, não adaptado. | 2026-09-10 | Não. No merge da Fase 4, aceitar a versão da base (`git checkout --theirs`) resolve sozinho. |
| `supabase/config.toml` | Acrescentar o schema do domínio do cliente a `[api] schemas` quando a Fase 4 criar o schema `gold`. **Ainda não feito** — registrado por antecipação, porque é uma linha da base que o cliente precisa editar. | — | — |

## Por que este arquivo existe

Divergência entre a base e um cliente é inevitável. O problema nunca foi a divergência: foi ela
ser descoberta no meio de um merge conflitado, sem ninguém lembrar por que aquele arquivo tinha
sido mexido.

Regra prática: **se um patch sobreviveu a três merges, ele provavelmente devia ser uma costura
na base.** Nesse caso, abra a discussão no repo base em vez de reaplicá-lo pela quarta vez.
