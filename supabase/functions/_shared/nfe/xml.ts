// Leitor de XML de NF-e, puro (sem DOM, sem Vite, sem Supabase): o mesmo código
// roda no navegador (src/lib/nfe.ts reexporta daqui) e nas Edge Functions do
// Bling, que importam a nota sozinhas (bling-webhook, bling-sincronizar).
//
// A nota de compra de ouro NÃO traz o teor (o item é genérico, "JOIAS
// DIVERSAS...") e o peso vem na quantidade do item, em KG. O quadro "Peso
// bruto" do transporte vem zerado e é ignorado. Na venda, o teor costuma vir
// na descrição ("Joia de ouro 18k"): regras.ts, teorDaDescricao.

export type FormaNota = "pix" | "ted" | "dinheiro" | "pix_dinheiro" | "ted_dinheiro";

// `codigo` é o cProd: o código do produto no Bling, por onde se acha o peso do cadastro.
export type ItemNota = {
  descricao: string; codigo: string | null; quantidade: number; unidade: string | null;
  valorUnitario: number; valorTotal: number; pesoG: number | null;
};
export type ParcelaNota = { vencimento: string; valor: number };

export type NotaLida = {
  origem: "xml" | "pdf";
  chave: string | null;
  numero: string | null;
  serie: string | null;
  tipo: "entrada" | "saida" | null;
  dataEmissao: string | null; // yyyy-mm-dd
  emitCnpj: string | null;
  destDocumento: string | null; // CPF (11) ou CNPJ (14), só dígitos
  destNome: string | null;
  endereco: { logradouro: string | null; numero: string | null; complemento: string | null; bairro: string | null; cidade: string | null; uf: string | null; cep: string | null };
  valor: number | null;
  pesoG: number | null;
  descricao: string | null;
  formaPagamento: FormaNota | null;
  // Para a venda (NF-e de saída). O PDF da DANFE não os traz com segurança: vêm vazios.
  itens: ItemNota[];
  desconto: number; // ICMSTot/vDesc
  acrescimos: number; // frete + seguro + outras despesas + ST + IPI
  finalidade: string | null; // finNFe: 1 normal, 2 complementar, 3 ajuste, 4 devolução
  natOp: string | null; // natureza da operação, como o emitente escreveu
  cfops: string[]; // CFOP de cada item, sem repetir
  referencias: string[]; // NFref/refNFe: chaves das notas a que esta se refere (a devolução aponta a original)
  parcelas: ParcelaNota[]; // cobr/dup
  tPags: string[]; // códigos de meio de pagamento, crus
  avisos: string[];
};

export const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "") || null;
export const arred3 = (n: number) => Math.round(n * 1000) / 1000;

/** Dígito verificador da chave de acesso: módulo 11, pesos 2 a 9 da direita para a esquerda. */
export function validarChave(chave: string | null): boolean {
  if (!chave || !/^\d{44}$/.test(chave)) return false;
  let soma = 0;
  let peso = 2;
  for (let i = 42; i >= 0; i--) {
    soma += Number(chave[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(chave[43]);
}

/** Campos embutidos na chave: cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) código(8) DV(1). */
export function partesDaChave(chave: string) {
  return {
    emitCnpj: chave.slice(6, 20),
    modelo: chave.slice(20, 22),
    serie: String(Number(chave.slice(22, 25))),
    numero: String(Number(chave.slice(25, 34))),
  };
}

/** Peso em gramas a partir de unidade + quantidade do item. null se a unidade não for de massa. */
export function pesoEmGramas(unidade: string | null, quantidade: number): number | null {
  const u = (unidade ?? "").trim().toUpperCase();
  if (u === "KG") return arred3(quantidade * 1000);
  if (u === "G" || u === "GR" || u === "GRAMA" || u === "GRAMAS") return arred3(quantidade);
  return null;
}

/**
 * tPag do grupo de pagamento → forma da compra. 17 PIX, 18 transferência; o resto não se aplica.
 * "01 – Dinheiro" sozinho não vale: o Bling da L'FEMME grava 01 em toda nota de entrada e a
 * compra é paga por PIX (30/10/2026). Cai no padrão PIX; quem pagou em dinheiro troca na compra.
 * Junto com PIX ou TED, o 01 continua dizendo que parte foi em dinheiro.
 */
function formaDoTPag(codigos: string[]): FormaNota | null {
  const pix = codigos.includes("17");
  const ted = codigos.includes("18");
  const din = codigos.includes("01");
  if (pix && din) return "pix_dinheiro";
  if (ted && din) return "ted_dinheiro";
  if (pix) return "pix";
  if (ted) return "ted";
  return null;
}

export type FormaRecebimentoNota = "pix" | "ted" | "dinheiro" | "cartao_debito" | "cartao_credito" | "boleto" | "outro";

/** tPag → forma de recebimento da venda (FORMAS_RECEBIMENTO em src/lib/venda.ts). Vale o primeiro meio da nota. */
export function formaRecebimentoDoTPag(codigos: string[]): FormaRecebimentoNota {
  const mapa: Record<string, FormaRecebimentoNota> = {
    "17": "pix", "18": "ted", "01": "dinheiro", "03": "cartao_credito", "04": "cartao_debito", "15": "boleto",
  };
  for (const c of codigos) if (mapa[c]) return mapa[c];
  return "outro";
}

const TPAG: Record<string, string> = {
  "01": "Dinheiro", "02": "Cheque", "03": "Cartão de crédito", "04": "Cartão de débito", "05": "Crédito loja",
  "10": "Vale-alimentação", "11": "Vale-refeição", "12": "Vale-presente", "13": "Vale-combustível",
  "15": "Boleto", "16": "Depósito", "17": "PIX", "18": "Transferência", "19": "Fidelidade",
  "90": "Sem pagamento", "99": "Outros",
};

/** "99 – Outros": o meio de pagamento como a nota o declara (leiaute da NF-e). */
export const rotuloTPag = (codigo: string) => `${codigo} – ${TPAG[codigo] ?? "Desconhecido"}`;

const arred2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: string | null) => (v == null || v === "" || Number.isNaN(Number(v)) ? 0 : Number(v));

// --- XML --------------------------------------------------------------

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodificar = (v: string) =>
  v.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTIDADES[e] ?? m);

// Aceita prefixo de namespace (<nfe:nNF>) e atributos na tag de abertura.
const bloco = (xml: string | null, nome: string) => {
  if (!xml) return null;
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nome}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : null;
};
const tag = (xml: string | null, nome: string) => {
  const v = bloco(xml, nome);
  return v == null ? null : decodificar(v.trim()) || null;
};
const blocos = (xml: string, nome: string) =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${nome}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${nome}>`, "g"))].map((m) => m[1]);

export function parseNfeXml(texto: string): NotaLida {
  const avisos: string[] = [];
  const inf = bloco(texto, "infNFe");
  if (!inf) throw new Error("Não é um XML de NF-e (sem o grupo infNFe).");

  const idAttr = texto.match(/<(?:\w+:)?infNFe\b[^>]*\bId="NFe(\d{44})"/)?.[1] ?? null;
  const chave = soDigitos(tag(texto, "chNFe")) ?? idAttr;

  const ide = bloco(inf, "ide");
  const emit = bloco(inf, "emit");
  const dest = bloco(inf, "dest");
  const ender = bloco(dest, "enderDest");
  const tpNF = tag(ide, "tpNF");

  let pesoG: number | null = 0;
  const descricoes: string[] = [];
  const itens: ItemNota[] = [];
  for (const det of blocos(inf, "det")) {
    const prod = bloco(det, "prod");
    const xProd = tag(prod, "xProd");
    if (xProd) descricoes.push(xProd);
    const g = pesoEmGramas(tag(prod, "uCom"), Number(tag(prod, "qCom") ?? "NaN"));
    if (g == null || Number.isNaN(g)) pesoG = null;
    else if (pesoG != null) pesoG = arred3(pesoG + g);
    itens.push({
      descricao: xProd ?? "Item sem descrição",
      codigo: tag(prod, "cProd"),
      quantidade: num(tag(prod, "qCom")),
      unidade: tag(prod, "uCom"),
      valorUnitario: num(tag(prod, "vUnCom")),
      valorTotal: num(tag(prod, "vProd")),
      pesoG: g == null || Number.isNaN(g) || g <= 0 ? null : g,
    });
  }
  const entrada = tpNF === "0";
  if (!descricoes.length) avisos.push("A nota não tem itens.");
  // O aviso é só da compra de ouro (entrada). Na venda o item costuma ser unidade, e o
  // peso vem do item ou do cadastro do produto no Bling (regras.ts, pesoDoProduto).
  if (pesoG == null && entrada) avisos.push("Unidade do item não é de peso (KG ou g): peso não lido.");
  if (pesoG === 0) pesoG = null;

  const tot = bloco(inf, "ICMSTot");
  const vNF = tag(tot, "vNF");
  const tPags = blocos(bloco(inf, "pag") ?? "", "tPag").map((v) => v.trim());
  const acrescimos = arred2(["vFrete", "vSeg", "vOutro", "vST", "vIPI"].reduce((a, t) => a + num(tag(tot, t)), 0));
  const parcelas = blocos(bloco(inf, "cobr") ?? "", "dup")
    .map((d) => ({ vencimento: tag(d, "dVenc") ?? "", valor: num(tag(d, "vDup")) }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.vencimento));

  return {
    origem: "xml",
    chave,
    numero: tag(ide, "nNF"),
    serie: tag(ide, "serie"),
    tipo: tpNF === "0" ? "entrada" : tpNF === "1" ? "saida" : null,
    dataEmissao: (tag(ide, "dhEmi") ?? tag(ide, "dEmi"))?.slice(0, 10) ?? null,
    emitCnpj: soDigitos(tag(emit, "CNPJ")),
    destDocumento: soDigitos(tag(dest, "CPF") ?? tag(dest, "CNPJ")),
    destNome: tag(dest, "xNome"),
    endereco: {
      logradouro: tag(ender, "xLgr"),
      numero: tag(ender, "nro"),
      complemento: tag(ender, "xCpl"),
      bairro: tag(ender, "xBairro"),
      cidade: tag(ender, "xMun"),
      uf: tag(ender, "UF")?.toUpperCase() ?? null,
      cep: soDigitos(tag(ender, "CEP")),
    },
    valor: vNF == null ? null : Number(vNF),
    pesoG,
    descricao: descricoes.join(" · ") || null,
    formaPagamento: formaDoTPag(tPags),
    itens,
    desconto: num(tag(tot, "vDesc")),
    acrescimos,
    finalidade: tag(ide, "finNFe"),
    natOp: tag(ide, "natOp"),
    cfops: [...new Set(blocos(inf, "det").map((d) => tag(bloco(d, "prod"), "CFOP")).filter((c): c is string => !!c))],
    referencias: blocos(ide ?? "", "refNFe").map((v) => soDigitos(v)).filter((c): c is string => !!c),
    parcelas,
    tPags,
    avisos,
  };
}

/** XML de NF-e em texto (arquivo ou Bling): lê e confere o dígito verificador da chave. */
export function lerXmlNfe(texto: string): NotaLida {
  const nota = parseNfeXml(texto);
  if (nota.chave && !validarChave(nota.chave)) nota.avisos.push("Dígito verificador da chave não confere.");
  return nota;
}
