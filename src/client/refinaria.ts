// Refinarias que compram da empresa, pelo CNPJ. A nota de saída para elas não traz
// parcela nem meio de pagamento útil, e a refinaria paga por TED 30 dias depois
// (SCHEMA.md): é o padrão sugerido na importação da venda.
//
// O CNPJ da contraparte ainda é placeholder no banco (CLAUDE.md, Pendências).
// Quando entrar, esta lista pode sair de lá.
export const REFINARIAS: Record<string, string> = {
  "52285473000186": "Aurora Minerals",
};

export const ehRefinaria = (documento: string | null | undefined) => !!documento && documento in REFINARIAS;

export const PRAZO_REFINARIA_DIAS = 30;
