import { createContext, useContext, useState, type ReactNode } from "react";
import { endOfMonth, format, parseISO, startOfMonth, subDays } from "date-fns";
import { ptBR } from "date-fns/locale";

// Período do app inteiro, como o seletor de empresa: escolhido no Painel, vale em
// Compras e Vendas. Guardado só na aba (sessionStorage): abrir o portal de novo
// volta para o mês atual, para ninguém ler "agosto" semanas depois sem perceber.

export type Periodo = { tipo: "mes"; mes: string } | { tipo: "dias"; dias: 7 | 30 | 60 | 90 } | { tipo: "tudo" };

// `frase` completa uma oração: "Nenhuma compra {frase}." → "nos últimos 30 dias".
export type Intervalo = { de: string | null; ate: string | null; rotulo: string; frase: string };

const KEY = "dexgold.periodo";
const mesAtual = (): Periodo => ({ tipo: "mes", mes: format(new Date(), "yyyy-MM") });

/** "mes:2026-09" · "dias:30" · "tudo" — o valor do Select. */
export const serializar = (p: Periodo) => (p.tipo === "mes" ? `mes:${p.mes}` : p.tipo === "dias" ? `dias:${p.dias}` : "tudo");

export function desserializar(v: string | null): Periodo | null {
  if (v === "tudo") return { tipo: "tudo" };
  const mes = v?.match(/^mes:(\d{4}-\d{2})$/);
  if (mes) return { tipo: "mes", mes: mes[1] };
  const dias = v?.match(/^dias:(7|30|60|90)$/);
  if (dias) return { tipo: "dias", dias: Number(dias[1]) as 7 | 30 | 60 | 90 };
  return null;
}

export const rotuloMes = (mes: string) => {
  const t = format(parseISO(`${mes}-01`), "MMMM 'de' yyyy", { locale: ptBR });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Datas inclusivas (aaaa-mm-dd). "Tudo" não corta: de e ate nulos. */
export function intervalo(p: Periodo): Intervalo {
  const iso = (d: Date) => format(d, "yyyy-MM-dd");
  if (p.tipo === "tudo") return { de: null, ate: null, rotulo: "Todo o período", frase: "em todo o período" };
  if (p.tipo === "dias") {
    const hoje = new Date();
    return { de: iso(subDays(hoje, p.dias - 1)), ate: iso(hoje), rotulo: `Últimos ${p.dias} dias`, frase: `nos últimos ${p.dias} dias` };
  }
  const inicio = parseISO(`${p.mes}-01`);
  return { de: iso(startOfMonth(inicio)), ate: iso(endOfMonth(inicio)), rotulo: rotuloMes(p.mes), frase: `em ${rotuloMes(p.mes).toLowerCase()}` };
}

type Ctx = { periodo: Periodo; setPeriodo: (p: Periodo) => void } & Intervalo;
const PeriodoCtx = createContext<Ctx>({ periodo: mesAtual(), setPeriodo: () => {}, ...intervalo(mesAtual()) });

export function PeriodoProvider({ children }: { children: ReactNode }) {
  const [periodo, setP] = useState<Periodo>(() => {
    try {
      return desserializar(sessionStorage.getItem(KEY)) ?? mesAtual();
    } catch {
      return mesAtual();
    }
  });

  const setPeriodo = (p: Periodo) => {
    try {
      sessionStorage.setItem(KEY, serializar(p));
    } catch {
      /* sem storage: vale só até recarregar */
    }
    setP(p);
  };

  return <PeriodoCtx.Provider value={{ periodo, setPeriodo, ...intervalo(periodo) }}>{children}</PeriodoCtx.Provider>;
}

export const usePeriodo = () => useContext(PeriodoCtx);
