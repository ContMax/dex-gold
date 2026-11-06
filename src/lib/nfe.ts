// Leitura de NF-e no cliente: o XML da nota ou o PDF da DANFE emitida pelo Bling.
//
// O leitor de XML mora em supabase/functions/_shared/nfe/xml.ts, porque as Edge
// Functions do Bling importam a nota sem passar pela tela; aqui fica o PDF, que
// depende do pdfjs e do worker do Vite.

import { arred3, lerXmlNfe, partesDaChave, pesoEmGramas, soDigitos, validarChave, type NotaLida } from "../../supabase/functions/_shared/nfe/xml.ts";

export * from "../../supabase/functions/_shared/nfe/xml.ts";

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
    natOp: null,
    cfops: [],
    referencias: [],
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
