// Traduz o histórico do extrato do Itaú para português de gente (13/11/2026).
// "PIX TRANSF Gabriel03/08" não diz que o dinheiro entrou nem de quem veio; aqui
// vira "Pix recebido de Gabriel". Só leitura: o texto original continua ao lado.

export type Leitura = { entrada: boolean; texto: string; nota?: string };

const titulo = (s: string) =>
  s.trim().toLowerCase().replace(/\s+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** Tira o "03/08" que o Itaú cola no fim do nome. */
const semData = (s: string) => s.replace(/\s*\d{2}\/\d{2}\s*$/, "").trim();

export function lerExtrato(memo: string | null | undefined, descricao: string | null | undefined, valor: number | null | undefined): Leitura {
  const entrada = (valor ?? 0) > 0;
  const bruto = (memo || descricao || "").trim();
  const t = bruto.toUpperCase().replace(/\s+/g, " ");
  const m = (re: RegExp) => t.match(re);

  let r: RegExpMatchArray | null;
  if ((r = m(/^PIX TRANSF (.+)$/))) return { entrada, texto: `Pix ${entrada ? "recebido de" : "enviado para"} ${titulo(semData(r[1]))}` };
  if ((r = m(/^PIX ENVIADO (.+)$/))) return { entrada, texto: `Pix enviado para ${titulo(r[1])}`, nota: "o banco corta o nome" };
  if (/^SISPAG FORNECEDORES/.test(t)) return { entrada, texto: "Pagamento a fornecedor (SISPAG)", nota: "o extrato não diz para quem; o sistema procura pelo valor e pela data" };
  if (/^SISPAG PIX/.test(t)) return { entrada, texto: "Pix pago pelo SISPAG (QR Code)" };
  if (/^SISPAG TRIB/.test(t)) return { entrada, texto: "Imposto pago pelo SISPAG" };
  if (/^REND PAGO APLIC/.test(t)) return { entrada, texto: "Rendimento da aplicação automática" };
  if (/^APL APLIC/.test(t)) return { entrada, texto: "Dinheiro foi para a aplicação automática" };
  if (/^RES APLIC/.test(t)) return { entrada, texto: "Resgate da aplicação automática" };
  if ((r = m(/^TED [\d.]+\s*(.+)$/))) return { entrada, texto: `TED ${entrada ? "recebida de" : "enviada para"} ${titulo(r[1])}` };
  if (/^DEV PIX/.test(t)) return { entrada, texto: "Pix devolvido (estorno)" };
  if ((r = m(/^BOLETO\s+PAGO (.+)$/))) return { entrada, texto: `Boleto pago: ${titulo(r[1])}` };
  if (/^FATURA ITAU/.test(t)) return { entrada, texto: "Fatura do cartão Itaú" };
  if (/^DEP DIN/.test(t)) return { entrada, texto: "Depósito em dinheiro" };
  if (/^REDE /.test(t)) return { entrada, texto: "Recebimento de cartão (Rede)" };
  if (/^IOF\b/.test(t)) return { entrada, texto: "IOF" };
  if (/^TAR/.test(t)) return { entrada, texto: "Tarifa do banco" };
  if (!bruto) return { entrada, texto: entrada ? "Entrada sem descrição" : "Saída sem descrição" };
  return { entrada, texto: `${entrada ? "Recebido de" : "Pago para"} ${titulo(bruto)}` };
}
