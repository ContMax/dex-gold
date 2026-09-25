/**
 * Identidade do cliente neste portal white-label.
 *
 * Primeiro arquivo de `src/client/` — território do cliente (CLAUDE.md). Login e
 * cabeçalho leem a marca daqui, e não de texto solto nos componentes da base:
 * outro cliente da Administra360 troca este arquivo e `public/client/`, não as
 * telas. As cores equivalentes estão em `tailwind.config.ts` (`grafite`, `ouro`).
 */
export const marca = {
  nome: "VO Joias",
  produto: "Portal financeiro",
  servico: "BPO financeiro",
  logoCliente: "/client/logo-VOJoias.png",
  plataforma: "Administra360",
  logoPlataforma: "/client/logo-administra.webp",
  simboloPlataforma: "/client/simbolo-administra.webp",
  suporte: "equipe ContMax",
} as const;

/**
 * Cores do cabeçalho. Cada empresa do grupo tem a própria loja e a própria logo;
 * o cabeçalho veste a da empresa escolhida no seletor, para ninguém lançar na
 * empresa errada sem perceber. `fundo` é sempre a cor exata do fundo da logo, para
 * ela se fundir à faixa sem virar "caixa".
 */
export type TemaCabecalho = {
  fundo: string;
  texto: string;
  /** Itens de menu inativos e ícones. Precisa de 4,5:1 sobre `fundo`. */
  suave: string;
  /** Filete do item ativo e anel de foco. */
  destaque: string;
  veuAtivo: string;
  veuHover: string;
  borda: string;
};

export type MarcaEmpresa = { nome: string; logo: string; tema: TemaCabecalho };

const marcaPadrao: MarcaEmpresa = {
  nome: marca.nome,
  logo: marca.logoCliente,
  tema: {
    fundo: "#2A2E30", // grafite
    texto: "#FFFFFF",
    suave: "#B8BDC0",
    destaque: "#C2A565", // ouro
    veuAtivo: "rgb(255 255 255 / 0.10)",
    veuHover: "rgb(255 255 255 / 0.05)",
    borda: "rgb(255 255 255 / 0.15)",
  },
};

/** Por CNPJ (só dígitos). Empresa ou sócio fora da lista usa a marca VO Joias. */
const marcasPorCnpj: Record<string, MarcaEmpresa> = {
  // L'femme Joias LTDA. Sobre o rosa, texto branco some (1,6:1): texto e filete
  // vão num vinho tirado do próprio rosa.
  "54589103000168": {
    nome: "L'Femme",
    // Só o monograma "LF": a 36px o logo inteiro (com FEMME JOIAS) vira um risco.
    // Original completo em public/client/logo-LFemme-original.png.
    logo: "/client/simbolo-LFemme.png",
    tema: {
      fundo: "#F3BAB9",
      texto: "#6B2E36", // 6,1:1 sobre o rosa
      suave: "#7D3F47", // 4,7:1
      destaque: "#6B2E36",
      veuAtivo: "rgb(255 255 255 / 0.45)",
      veuHover: "rgb(255 255 255 / 0.25)",
      borda: "rgb(107 46 54 / 0.25)",
    },
  },
};

export const marcaDaEmpresa = (documento: string | null | undefined): MarcaEmpresa =>
  marcasPorCnpj[(documento ?? "").replace(/\D/g, "")] ?? marcaPadrao;
