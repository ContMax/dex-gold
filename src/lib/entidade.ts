import type { Tables } from "@/integrations/supabase/client";
import { cnpjCurto } from "@/lib/format";

/**
 * Os regimes tributários aceitos.
 *
 * Fonte única: alimenta o dropdown do cadastro e a exibição em qualquer lugar.
 * Os valores curtos são os mesmos da constraint `entidade_regime_valido`
 * (migration 9008) — mudar aqui sem mudar lá deixa a tela oferecer algo que o
 * banco recusa.
 */
export const REGIMES = [
  { valor: "simples", rotulo: "Simples Nacional" },
  { valor: "presumido", rotulo: "Lucro Presumido" },
  { valor: "real", rotulo: "Lucro Real" },
  { valor: "mei", rotulo: "MEI" },
] as const;

export type Regime = (typeof REGIMES)[number]["valor"];

export const rotuloRegime = (v: string | null | undefined) =>
  REGIMES.find((r) => r.valor === v)?.rotulo ?? (v ?? "—");

type EntidadeRotulo = Pick<Tables<"entidade">, "nome" | "razao_social" | "documento" | "tipo">;

/**
 * Como a entidade aparece na tela: `44.439 Dex Gold Comercio de Joias LTDA`.
 *
 * O prefixo são os cinco primeiros dígitos do CNPJ — o suficiente para
 * distinguir empresas do mesmo grupo sem ocupar a largura toda do seletor.
 *
 * Sem CNPJ (pessoa física, ou empresa ainda sem documento) mostra só o nome,
 * sem prefixo vazio nem traço solto. E `nome` é o último recurso: a razão
 * social é opcional, o nome não.
 *
 * ⚠ Isto é só apresentação. `entidade.nome` continua sendo a chave de busca
 * literal usada em seed, smoke tests e em useEntidade — nunca troque o valor
 * gravado por causa de como ele aparece.
 */
export function rotuloEntidade(e: EntidadeRotulo): string {
  const nome = e.razao_social?.trim() || e.nome;
  const prefixo = e.tipo === "pj" ? cnpjCurto(e.documento) : "";
  return prefixo ? `${prefixo} ${nome}` : nome;
}
