import type { CSSProperties } from "react";

// Compra já enviada a uma empresa compradora: a linha inteira na cor dela (Cadastros → Clientes,
// `cliente.cor`, 9082). Sem cor cadastrada vale o da Alpha Minerals (#2F5D6A).
// As variáveis de cor são redefinidas no próprio <tr> para que text-muted-foreground,
// hover:text-foreground, border e o checkbox das células fiquem legíveis sem mexer célula por
// célula. Cores opacas porque o Tailwind aplica opacidade por cima de hsl(var(--x)).
export const COR_PADRAO_ENVIADA = "#2F5D6A";
export const LOGO_ALPHA = "/client/logo-alpha-minerals.png";

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const corValida = (cor: string | null | undefined): cor is string => !!cor && HEX.test(cor);

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function paraHsl([r, g, b]: [number, number, number]): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(((h * 60) + 360) % 360), s * 100, l * 100];
}

/** Luminância relativa (WCAG) 0–1. */
function luminancia(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Fundo escuro (texto branco) ou claro (texto escuro)? */
export const corEhEscura = (cor: string | null | undefined) =>
  luminancia(corValida(cor) ? cor : COR_PADRAO_ENVIADA) < 0.4;

const hsl = (h: number, s: number, l: number) => `${h} ${Math.round(s)}% ${Math.round(l)}%`;

/** Estilo da linha "enviada" para a cor da empresa compradora. */
export function estiloEnviada(cor: string | null | undefined): CSSProperties {
  const c = corValida(cor) ? cor : COR_PADRAO_ENVIADA;
  const [h, s, l] = paraHsl(rgb(c));
  const escura = luminancia(c) < 0.4;
  const vars = escura
    ? {
        "--foreground": "0 0% 100%",
        "--muted-foreground": hsl(h, Math.min(s, 30), 82),
        "--muted": hsl(h, s, Math.min(l + 8, 90)),
        "--border": hsl(h, Math.min(s, 30), Math.min(l + 12, 90)),
      }
    : {
        "--foreground": "0 0% 8%",
        "--muted-foreground": hsl(h, Math.min(s, 30), 25),
        "--muted": hsl(h, s, Math.max(l - 8, 10)),
        "--border": hsl(h, Math.min(s, 30), Math.max(l - 15, 10)),
      };
  return { backgroundColor: c, color: escura ? "#fff" : "#141414", ...vars } as CSSProperties;
}

/** Classes da linha enviada (cor de fundo e texto vêm do `estiloEnviada`). */
export const LINHA_ENVIADA = "hover:brightness-95 data-[state=selected]:brightness-90";

/** A logo da Alpha é o "Sim" (o texto fica para leitor de tela). Só para a Aurora; fundo escuro. */
export function MarcaEnviada({ texto = "Sim, enviada à Aurora", escura = true }: { texto?: string; escura?: boolean }) {
  return (
    <>
      <img src={LOGO_ALPHA} alt="" className={escura ? "h-5 w-auto brightness-0 invert" : "h-5 w-auto brightness-0"} />
      <span className="sr-only">{texto}</span>
    </>
  );
}
