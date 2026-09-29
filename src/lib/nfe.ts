// Leitura de NF-e no cliente: o XML da nota ou o PDF da DANFE emitida pelo Bling.
//
// O XML é a fonte exata. O PDF é lido pelo texto da DANFE, célula a célula, e
// depende do layout — por isso a chave de acesso é a âncora: dela saem UF,
// ano/mês, CNPJ do emitente, série e número sem olhar o layout, e o dígito
// verificador denuncia chave mal lida.
//
// A nota de compra de ouro NÃO traz o teor (o item é genérico, "JOIAS
// DIVERSAS...") e o peso vem na quantidade do item, em KG. O quadro "Peso
// bruto" do transporte vem zerado e é ignorado.

export type FormaNota = "pix" | "ted" | "dinheiro" | "pix_dinheiro" | "ted_dinheiro";

export type ItemNota = { descricao: string; quantidade: number; unidade: string | null; valorUnitario: number; valorTotal: number };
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
  parcelas: ParcelaNota[]; // cobr/dup
  tPags: string[]; // códigos de meio de pagamento, crus
  avisos: string[];
};

const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "") || null;
const arred3 = (n: number) => Math.round(n * 1000) / 1000;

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

/** tPag do grupo de pagamento → forma da compra. 17 PIX, 18 transferência, 01 dinheiro; o resto não se aplica. */
function formaDoTPag(codigos: string[]): FormaNota | null {
  const pix = codigos.includes("17");
  const ted = codigos.includes("18");
  const din = codigos.includes("01");
  if (pix && din) return "pix_dinheiro";
  if (ted && din) return "ted_dinheiro";
  if (pix) return "pix";
  if (ted) return "ted";
  if (din) return "dinheiro";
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
      quantidade: num(tag(prod, "qCom")),
      unidade: tag(prod, "uCom"),
      valorUnitario: num(tag(prod, "vUnCom")),
      valorTotal: num(tag(prod, "vProd")),
    });
  }
  const entrada = tpNF === "0";
  if (!descricoes.length) avisos.push("A nota não tem itens.");
  // Peso só importa na compra de ouro (entrada); na venda o item é unidade.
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

// --- PDF da DANFE -----------------------------------------------------

const numeroBr = (v: string | null | undefined) => {
  if (!v || !/^-?[\d.]+(,\d+)?$/.test(v.trim())) return null;
  return Number(v.trim().replace(/\./g, "").replace(",", "."));
};
const dataBr = (v: string | null | undefined) => {
  const m = v?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

/**
 * Lê a DANFE a partir das células de texto do PDF, na ordem em que o pdfjs
 * as devolve (rótulo seguido do valor). Campo não achado vira aviso.
 */
export function parseDanfe(celulas: string[]): NotaLida {
  const c = celulas.map((x) => x.trim()).filter(Boolean);
  const avisos: string[] = [];

  const idx = (rotulo: string, desde = 0) => {
    for (let i = desde; i < c.length; i++) if (c[i].toLowerCase() === rotulo.toLowerCase()) return i;
    return -1;
  };
  const apos = (rotulo: string, desde = 0) => {
    const i = idx(rotulo, desde);
    return i >= 0 && i + 1 < c.length ? c[i + 1] : null;
  };

  const chaveCel = c.find((x) => /^(\d{4}\s?){10}\d{4}$/.test(x));
  const chave = chaveCel ? chaveCel.replace(/\s/g, "") : null;
  if (!chave) throw new Error("Chave de acesso não encontrada no PDF: não parece uma DANFE.");

  const partes = partesDaChave(chave);
  if (partes.modelo !== "55") avisos.push(`Modelo ${partes.modelo} na chave: esperado 55 (NF-e).`);

  // "0-Entrada" "1-Saída" e em seguida o dígito do tipo.
  const iSaida = c.findIndex((x) => /^1\s*-\s*Sa[ií]da$/i.test(x));
  const tipoCel = iSaida >= 0 ? c[iSaida + 1] : null;
  const tipo = tipoCel === "0" ? "entrada" : tipoCel === "1" ? "saida" : null;
  if (!tipo) avisos.push("Tipo da nota (entrada/saída) não encontrado.");

  const iDest = idx("Destinatário/Remetente");
  if (iDest < 0) avisos.push("Bloco do destinatário não encontrado.");
  const d = Math.max(iDest, 0);

  const destNome = apos("Nome / Razão Social", d);
  const destDocumento = soDigitos(apos("CNPJ/CPF", d));
  const enderecoCel = apos("Endereço", d);
  const [logradouro, numeroEnd] = enderecoCel ? enderecoCel.split(/,\s*(?=[^,]*$)/) : [null, null];
  const uf = apos("UF", d);

  const valor = numeroBr(apos("Valor total da nota"));
  if (valor == null) avisos.push("Valor total da nota não encontrado.");

  // Itens: ... CFOP (9.999) · UN · Qtde · Preço un · Preço total ...
  let pesoG: number | null = 0;
  const descricoes: string[] = [];
  const iItens = idx("Itens da nota fiscal");
  for (let i = Math.max(iItens, 0); i < c.length - 2; i++) {
    if (!/^\d\.\d{3}$/.test(c[i]) || numeroBr(c[i + 2]) == null || !/^[A-Za-z]{1,6}$/.test(c[i + 1])) continue;
    descricoes.push(c[i - 3]);
    const g = pesoEmGramas(c[i + 1], numeroBr(c[i + 2])!);
    if (g == null) pesoG = null;
    else if (pesoG != null) pesoG = arred3(pesoG + g);
  }
  if (!descricoes.length) avisos.push("Itens da nota não encontrados.");
  if (pesoG == null) avisos.push("Unidade do item não é de peso (KG ou g): peso não lido.");
  if (pesoG === 0) pesoG = null;

  return {
    origem: "pdf",
    chave,
    numero: partes.numero,
    serie: partes.serie,
    tipo,
    dataEmissao: dataBr(apos("Data emissão", d)) ?? dataBr(apos("Data de emissão", d)),
    emitCnpj: partes.emitCnpj,
    destDocumento,
    destNome,
    endereco: {
      logradouro: logradouro?.trim() || null,
      numero: numeroEnd?.trim() || null,
      complemento: null,
      bairro: apos("Bairro", d),
      cidade: apos("Município", d),
      uf: uf && /^[A-Za-z]{2}$/.test(uf) ? uf.toUpperCase() : null,
      cep: soDigitos(apos("CEP", d)),
    },
    valor,
    pesoG,
    descricao: descricoes.join(" · ") || null,
    formaPagamento: null,
    itens: [],
    desconto: 0,
    acrescimos: 0,
    finalidade: null,
    parcelas: [],
    tPags: [],
    avisos,
  };
}

// --- arquivo ------------------------------------------------------------

// Worker pelo `?worker` do Vite: sai como .js no build. Com `?url` ele sairia
// .mjs, extensão que o Apache da Hostinger pode servir com o MIME errado.
let workerPdf: Worker | null = null;

async function celulasDoPdf(arquivo: File): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  if (!workerPdf) {
    const { default: PdfWorker } = await import("pdfjs-dist/build/pdf.worker.min.mjs?worker");
    workerPdf = new PdfWorker();
    pdfjs.GlobalWorkerOptions.workerPort = workerPdf;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
  const celulas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const conteudo = await (await doc.getPage(p)).getTextContent();
    for (const item of conteudo.items) if ("str" in item) celulas.push(item.str);
  }
  return celulas;
}

export async function lerNotaFiscal(arquivo: File): Promise<NotaLida> {
  const nome = arquivo.name.toLowerCase();
  if (!(nome.endsWith(".pdf") || arquivo.type === "application/pdf")) {
    return lerXmlNfe(new TextDecoder("utf-8").decode(await arquivo.arrayBuffer()));
  }
  const nota = parseDanfe(await celulasDoPdf(arquivo));
  if (nota.chave && !validarChave(nota.chave)) nota.avisos.push("Dígito verificador da chave não confere.");
  return nota;
}
