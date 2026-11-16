import type { CSSProperties } from "react";

// Compra já informada à Aurora (12/11/2026): a linha inteira na cor da Alpha Minerals
// (#2F5D6A = 193 39% 30%). As variáveis de cor são redefinidas no próprio <tr> para que
// text-muted-foreground, hover:text-foreground, border e o checkbox (accent-foreground) das
// células fiquem legíveis no fundo escuro sem mexer célula por célula. Cores opacas porque o
// Tailwind aplica opacidade por cima de hsl(var(--x)).
export const LINHA_ENVIADA =
  "bg-[#2F5D6A] text-white hover:bg-[#2F5D6A]/90 data-[state=selected]:bg-[#244A55]";
export const CORES_ENVIADA = {
  "--foreground": "0 0% 100%",
  "--muted-foreground": "193 25% 82%",
  "--muted": "193 39% 38%",
  "--border": "193 30% 42%",
} as CSSProperties;
export const LOGO_ALPHA = "/client/logo-alpha-minerals.png";

/** A logo da Alpha é o "Sim" (o texto fica para leitor de tela). Pensada para o fundo da LINHA_ENVIADA. */
export function MarcaEnviada({ texto = "Sim, enviada à Aurora" }: { texto?: string }) {
  return (
    <>
      <img src={LOGO_ALPHA} alt="" className="h-5 w-auto brightness-0 invert" />
      <span className="sr-only">{texto}</span>
    </>
  );
}
