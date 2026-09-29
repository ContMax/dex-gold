// Parser de OFX no cliente. OFX 1.x é SGML sem fechamento de tag: cada
// <TAG>valor termina na próxima tag ou quebra de linha.

export type OfxTransacao = { fitid: string; data: string; valor: number; descricao: string | null; memo: string | null };
export type OfxExtrato = { periodoIni: string | null; periodoFim: string | null; transacoes: OfxTransacao[] };

const tag = (bloco: string, nome: string) => {
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, "i"));
  return m ? m[1].trim() : null;
};

// "20260902154403" com sufixo de fuso → 2026-09-02 (só os 8 primeiros dígitos importam)
const dataOfx = (v: string | null) => (v && v.length >= 8 ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

export function parseOfx(texto: string): OfxExtrato {
  const transacoes: OfxTransacao[] = [];
  // O Itaú monta o FITID com data + valor: dois pagamentos iguais no mesmo dia
  // saem com o mesmo FITID, e o índice (conta_id, fitid) descartaria o segundo.
  // A repetição ganha sufixo pela ordem no arquivo (#2, #3), o que mantém a
  // reimportação do mesmo arquivo sem duplicar.
  const vistos = new Map<string, number>();
  for (const m of texto.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)) {
    const b = m[1];
    const fitidOriginal = tag(b, "FITID");
    const data = dataOfx(tag(b, "DTPOSTED"));
    const valor = Number((tag(b, "TRNAMT") ?? "").replace(",", "."));
    if (!fitidOriginal || !data || Number.isNaN(valor)) continue;
    const ocorrencia = (vistos.get(fitidOriginal) ?? 0) + 1;
    vistos.set(fitidOriginal, ocorrencia);
    const fitid = ocorrencia === 1 ? fitidOriginal : `${fitidOriginal}#${ocorrencia}`;
    transacoes.push({ fitid, data, valor, descricao: tag(b, "NAME"), memo: tag(b, "MEMO") });
  }
  return { periodoIni: dataOfx(tag(texto, "DTSTART")), periodoFim: dataOfx(tag(texto, "DTEND")), transacoes };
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
