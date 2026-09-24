// Os valores espelham o check `venda_balcao_forma_valida` da 9016.
export const FORMAS_RECEBIMENTO = [
  { valor: "pix", rotulo: "PIX" },
  { valor: "dinheiro", rotulo: "Dinheiro" },
  { valor: "cartao_debito", rotulo: "Cartão de débito" },
  { valor: "cartao_credito", rotulo: "Cartão de crédito" },
  { valor: "ted", rotulo: "TED" },
  { valor: "boleto", rotulo: "Boleto" },
  { valor: "outro", rotulo: "Outro" },
] as const;

export type FormaRecebimento = (typeof FORMAS_RECEBIMENTO)[number]["valor"];

export const rotuloForma = (v: string | null | undefined) =>
  FORMAS_RECEBIMENTO.find((f) => f.valor === v)?.rotulo ?? v ?? "—";
