import { createContext, useContext, useState, type ReactNode } from "react";
import { endOfMonth, format, isValid, parseISO, startOfMonth, subDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { data as fmtData } from "@/lib/format";

// Período do app inteiro, como o seletor de empresa: escolhido no Painel, vale em
// Compras e Vendas. Guardado só na aba (sessionStorage): abrir o portal de novo
// volta para o mês atual, para ninguém ler "agosto" semanas depois sem perceber.
// Relatórios tem um provider próprio (outra chave e outro padrão): o período de lá não
// mexe no das outras abas.

export const JANELAS = [7, 30, 60, 90] as const;
export type Dias = (typeof JANELAS)[number];

export type Periodo =
  | { tipo: "mes"; mes: string }
  | { tipo: "dias"; dias: Dias }
  | { tipo: "intervalo"; de: string; ate: string }
  | { tipo: "tudo" };

// `frase` completa uma oração: "Nenhuma compra {frase}." → "nos últimos 30 dias".
export type Intervalo = { de: string | null; ate: string | null; rotulo: string; frase: string };

const KEY = "dexgold.periodo";
const mesAtual = (): Periodo => ({ tipo: "mes", mes: format(new Date(), "yyyy-MM") });

/** "mes:2026-09" · "dias:30" · "intervalo:2026-10-12:2026-10-18" · "tudo" — o valor do Select. */
export const serializar = (p: Periodo) =>
  p.tipo === "mes" ? `mes:${p.mes}` : p.tipo === "dias" ? `dias:${p.dias}` : p.tipo === "intervalo" ? `intervalo:${p.de}:${p.ate}` : "tudo";

export function desserializar(v: string | null): Periodo | null {
  if (v === "tudo") return { tipo: "tudo" };
  const mes = v?.match(/^mes:(\d{4}-\d{2})$/);
  if (mes) return { tipo: "mes", mes: mes[1] };
  const dias = Number(v?.match(/^dias:(\d+)$/)?.[1]);
  if (JANELAS.includes(dias as Dias)) return { tipo: "dias", dias: dias as Dias };
  const livre = v?.match(/^intervalo:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/);
  if (livre && livre[1] <= livre[2] && isValid(parseISO(livre[1])) && isValid(parseISO(livre[2]))) {
    return { tipo: "intervalo", de: livre[1], ate: livre[2] };
  }
  return null;
}

export const rotuloMes = (mes: string) => {
  const t = format(parseISO(`${mes}-01`), "MMMM 'de' yyyy", { locale: ptBR });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** "12/10 a 18/10/2026"; o ano só aparece no início quando os anos diferem. */
export const rotuloIntervalo = (de: string, ate: string) =>
  de === ate ? fmtData(de) : `${de.slice(0, 4) === ate.slice(0, 4) ? format(parseISO(de), "dd/MM") : fmtData(de)} a ${fmtData(ate)}`;

/** Datas inclusivas (aaaa-mm-dd). "Tudo" não corta: de e ate nulos. */
export function intervalo(p: Periodo): Intervalo {
  const iso = (d: Date) => format(d, "yyyy-MM-dd");
  if (p.tipo === "tudo") return { de: null, ate: null, rotulo: "Todo o período", frase: "em todo o período" };
  if (p.tipo === "dias") {
    const hoje = new Date();
    return { de: iso(subDays(hoje, p.dias - 1)), ate: iso(hoje), rotulo: `Últimos ${p.dias} dias`, frase: `nos últimos ${p.dias} dias` };
  }
  if (p.tipo === "intervalo") return { de: p.de, ate: p.ate, rotulo: rotuloIntervalo(p.de, p.ate), frase: `de ${fmtData(p.de)} a ${fmtData(p.ate)}` };
  const inicio = parseISO(`${p.mes}-01`);
  return { de: iso(startOfMonth(inicio)), ate: iso(endOfMonth(inicio)), rotulo: rotuloMes(p.mes), frase: `em ${rotuloMes(p.mes).toLowerCase()}` };
}

type Ctx = { periodo: Periodo; setPeriodo: (p: Periodo) => void } & Intervalo;
const PeriodoCtx = createContext<Ctx>({ periodo: mesAtual(), setPeriodo: () => {}, ...intervalo(mesAtual()) });

export function PeriodoProvider({ children, chave = KEY, inicial = mesAtual }: {
  children: ReactNode; chave?: string; inicial?: () => Periodo;
}) {
  const [periodo, setP] = useState<Periodo>(() => {
    try {
      return desserializar(sessionStorage.getItem(chave)) ?? inicial();
    } catch {
      return inicial();
    }
  });

  const setPeriodo = (p: Periodo) => {
    try {
      sessionStorage.setItem(chave, serializar(p));
    } catch {
      /* sem storage: vale só até recarregar */
    }
    setP(p);
  };

  return <PeriodoCtx.Provider value={{ periodo, setPeriodo, ...intervalo(periodo) }}>{children}</PeriodoCtx.Provider>;
}

export const usePeriodo = () => useContext(PeriodoCtx);
