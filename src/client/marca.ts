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
