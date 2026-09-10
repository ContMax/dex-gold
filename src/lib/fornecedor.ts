/**
 * Indicador de contribuinte de ICMS do destinatário.
 *
 * São os mesmos três códigos do campo `indIEDest` da NF-e — guardados como a
 * SEFAZ os define, para que a importação de XML não precise traduzir nada.
 * A lista aqui é a mesma da constraint `fornecedor_contribuinte_valido`
 * (migration 9011); mudar de um lado sem mudar do outro faz a tela oferecer o
 * que o banco recusa.
 */
export const CONTRIBUINTE = [
  { valor: "1", rotulo: "1 · Contribuinte de ICMS" },
  { valor: "2", rotulo: "2 · Contribuinte isento de inscrição" },
  { valor: "9", rotulo: "9 · Não contribuinte" },
] as const;

export const rotuloContribuinte = (v: string | null | undefined) =>
  CONTRIBUINTE.find((c) => c.valor === v)?.rotulo ?? (v ?? "—");
