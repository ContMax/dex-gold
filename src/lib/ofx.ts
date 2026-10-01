// Parser de OFX no cliente. OFX 1.x é SGML sem fechamento de tag: cada
// <TAG>valor termina na próxima tag ou quebra de linha.

export type OfxTransacao = { fitid: string; data: string; valor: number; descricao: string | null; memo: string | null };
// Linha que não dá para importar não pode sumir em silêncio: volta aqui com o motivo.
export type OfxDescartada = { fitid: string | null; data: string | null; valor: string | null; motivo: string };
export type OfxExtrato = { periodoIni: string | null; periodoFim: string | null; transacoes: OfxTransacao[]; descartadas: OfxDescartada[] };

const tag = (bloco: string, nome: string) => {
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, "i"));
  return m ? m[1].trim() : null;
};

// "20260902154403" com sufixo de fuso → 2026-09-02 (só os 8 primeiros dígitos importam)
const dataOfx = (v: string | null) => (v && v.length >= 8 ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

// O padrão OFX é ponto decimal ("-1234.56"), mas há banco que manda vírgula
// ("-1234,56") e até milhar ("-1.234,56"). Com os dois separadores, o último é
// o decimal; só com vírgula, ela é o decimal; só com ponto, vale o padrão.
export const valorOfx = (v: string | null) => {
  const t = (v ?? "").replace(/\s/g, "");
  if (!/^[+-]?[\d.,]*\d$/.test(t)) return Number.NaN;
  const temPonto = t.includes(".");
  const temVirgula = t.includes(",");
  if (temPonto && temVirgula) {
    const dec = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
    return Number(`${t.slice(0, dec).replace(/[.,]/g, "")}.${t.slice(dec + 1)}`);
  }
  return Number(temVirgula ? t.replace(",", ".") : t);
};

export function parseOfx(texto: string): OfxExtrato {
  const transacoes: OfxTransacao[] = [];
  const descartadas: OfxDescartada[] = [];
  // O Itaú monta o FITID com data + valor: dois pagamentos iguais no mesmo dia
  // saem com o mesmo FITID, e o índice (conta_id, fitid) descartaria o segundo.
  // A repetição ganha sufixo pela ordem no arquivo (#2, #3), o que mantém a
  // reimportação do mesmo arquivo sem duplicar.
  const vistos = new Map<string, number>();
  for (const m of texto.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)) {
    const b = m[1];
    const fitidOriginal = tag(b, "FITID");
    const data = dataOfx(tag(b, "DTPOSTED"));
    const bruto = tag(b, "TRNAMT");
    const valor = valorOfx(bruto);
    const motivo = !fitidOriginal ? "sem FITID" : !data ? "sem data" : Number.isNaN(valor) ? "valor ilegível" : null;
    if (motivo) {
      descartadas.push({ fitid: fitidOriginal, data, valor: bruto, motivo });
      continue;
    }
    const ocorrencia = (vistos.get(fitidOriginal!) ?? 0) + 1;
    vistos.set(fitidOriginal!, ocorrencia);
    const fitid = ocorrencia === 1 ? fitidOriginal! : `${fitidOriginal}#${ocorrencia}`;
    transacoes.push({ fitid, data: data!, valor, descricao: tag(b, "NAME"), memo: tag(b, "MEMO") });
  }
  return { periodoIni: dataOfx(tag(texto, "DTSTART")), periodoFim: dataOfx(tag(texto, "DTEND")), transacoes, descartadas };
}

export async function lerOfx(arquivo: File): Promise<OfxExtrato & { hash: string }> {
  const bytes = await arquivo.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  const cabecalho = new TextDecoder("latin1").decode(bytes.slice(0, 400));
  const charset = /CHARSET:1252/i.test(cabecalho) ? "windows-1252" : "utf-8";
  const texto = new TextDecoder(charset).decode(bytes);
  return { ...parseOfx(texto), hash };
}
