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
