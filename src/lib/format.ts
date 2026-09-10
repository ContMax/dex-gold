import { format, parseISO } from "date-fns";

const brlFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const numFmt = (casas: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

// Agregação sem linhas devolve null, não zero — e a tela mostra "—", não R$ 0,00.
export const brl = (v: number | null | undefined) => (v == null ? "—" : brlFmt.format(v));
export const num = (v: number | null | undefined, casas = 2) => (v == null ? "—" : numFmt(casas).format(v));
export const gramas = (v: number | null | undefined) => (v == null ? "—" : `${numFmt(3).format(v)} g`);
export const pct = (v: number | null | undefined, casas = 1) => (v == null ? "—" : `${numFmt(casas).format(v * 100)}%`);
export const data = (iso: string | null | undefined) => (iso ? format(parseISO(iso), "dd/MM/yyyy") : "—");
export const hoje = () => format(new Date(), "yyyy-MM-dd");
export const cpf = (v: string | null | undefined) => (v && v.length === 11 ? v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : v ?? "");
export const cnpj = (v: string | null | undefined) =>
  v && v.length === 14
    ? v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")
    : (v ?? "");
/** Aceita CPF (11) ou CNPJ (14) e formata conforme o tamanho. */
export const documento = (v: string | null | undefined) =>
  v?.length === 14 ? cnpj(v) : cpf(v);
/** Os cinco primeiros dígitos do CNPJ, como "44.439" — o prefixo do cabeçalho. */
export const cnpjCurto = (v: string | null | undefined) =>
  v && v.length === 14 ? `${v.slice(0, 2)}.${v.slice(2, 5)}` : "";
export const cep = (v: string | null | undefined) =>
  v && v.length === 8 ? v.replace(/(\d{5})(\d{3})/, "$1-$2") : (v ?? "");
export const telefone = (v: string | null | undefined) =>
  v && v.length === 11
    ? v.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3")
    : v && v.length === 10
      ? v.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3")
      : (v ?? "");
