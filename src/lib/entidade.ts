import type { Tables } from "@/integrations/supabase/client";
import { cnpjRaiz } from "@/lib/format";

/**
 * Os regimes tributários aceitos.
 *
 * Fonte única: alimenta o dropdown do cadastro e a exibição em qualquer lugar.
 * Os valores curtos são os mesmos da constraint `entidade_regime_valido`
 * (migration 9008) — mudar aqui sem mudar lá deixa a tela oferecer algo que o
 * banco recusa.
 */
export const REGIMES = [
  { valor: "simples", rotulo: "Simples Nacional" },
  { valor: "presumido", rotulo: "Lucro Presumido" },
  { valor: "real", rotulo: "Lucro Real" },
  { valor: "mei", rotulo: "MEI" },
] as const;

export type Regime = (typeof REGIMES)[number]["valor"];

export const rotuloRegime = (v: string | null | undefined) =>
  REGIMES.find((r) => r.valor === v)?.rotulo ?? (v ?? "—");

/**
 * Natureza jurídica da PJ — o "tipo de empresa".
 *
 * Mesmos valores da constraint `entidade_natureza_juridica_valida` (migration
 * 9015). ⚠ `mei` aqui é a forma jurídica; o `mei` de REGIMES é o tributário.
 */
export const NATUREZAS_JURIDICAS = [
  { valor: "mei", rotulo: "MEI", descricao: "Microempreendedor Individual" },
  { valor: "ei", rotulo: "EI", descricao: "Empresário Individual" },
  { valor: "ltda", rotulo: "LTDA", descricao: "Sociedade Limitada" },
  { valor: "slu", rotulo: "SLU", descricao: "Sociedade Limitada Unipessoal" },
  { valor: "sa", rotulo: "S/A", descricao: "Sociedade Anônima" },
  { valor: "ss", rotulo: "SS", descricao: "Sociedade Simples" },
  { valor: "outra", rotulo: "Outra", descricao: "Outra natureza jurídica" },
] as const;

export const rotuloNaturezaJuridica = (v: string | null | undefined) =>
  NATUREZAS_JURIDICAS.find((n) => n.valor === v)?.rotulo ?? (v ?? "—");

type EntidadeRotulo = Pick<Tables<"entidade">, "nome" | "razao_social" | "documento" | "tipo">;

/**
 * Quantos caracteres da razão social cabem no rótulo antes de reticências.
 *
 * É um número fixo de propósito: o seletor do cabeçalho fica com largura
 * previsível, e todas as entidades ocupam a mesma faixa, em vez de a lista
 * dançar conforme o tamanho do nome de cada uma.
 */
export const LIMITE_NOME = 24;

/** Corta em `limite` caracteres e fecha com reticências. */
export function encurtar(texto: string, limite = LIMITE_NOME): string {
  return texto.length > limite ? `${texto.slice(0, limite).trimEnd()}…` : texto;
}

/**
 * Como a entidade aparece na tela: `44.439.352 Dex Gold Comercio de Joi…`.
 *
 * O prefixo é a raiz do CNPJ — os 8 primeiros dígitos, que identificam a
 * empresa. Sem CNPJ (pessoa física, ou empresa ainda sem documento) mostra só o
 * nome, sem prefixo vazio nem traço solto. E `nome` é o último recurso: a razão
 * social é opcional, o nome não.
 *
 * `limite: 0` devolve o nome inteiro, para onde houver espaço.
 *
 * ⚠ Isto é só apresentação. `entidade.nome` continua sendo a chave de busca
 * literal usada em seed, smoke tests e em useEntidade — nunca troque o valor
 * gravado por causa de como ele aparece.
 */
export function rotuloEntidade(e: EntidadeRotulo, limite = LIMITE_NOME): string {
  // Razão social é só de PJ — PF antiga pode tê-la gravada, e é ignorada.
  const nome = (e.tipo === "pj" && e.razao_social?.trim()) || e.nome;
  const curto = limite > 0 ? encurtar(nome, limite) : nome;
  const prefixo = e.tipo === "pj" ? cnpjRaiz(e.documento) : "";
  return prefixo ? `${prefixo} ${curto}` : curto;
}

/** O rótulo sem corte, para o `title` de quem mostra a versão encurtada. */
export const rotuloEntidadeCompleto = (e: EntidadeRotulo) => rotuloEntidade(e, 0);

/**
 * `socio_majoritario_id` (migration 9028): na PJ, a PF dona do CNPJ.
 *
 * Declarado à parte enquanto `types.ts` não é regenerado depois da 9028 — com o
 * tipo novo, a interseção continua valendo e pode sair. Antes de a coluna existir
 * no banco, o campo simplesmente não vem e tudo cai na marca padrão.
 */
type EntidadeComSocio = Tables<"entidade"> & { socio_majoritario_id?: string | null };

/**
 * A empresa cuja marca vale para a entidade escolhida: ela mesma, se for PJ; se
 * for PF, a PJ de que ela é sócia majoritária.
 */
export function empresaDaMarca(entidades: Tables<"entidade">[], id: string): Tables<"entidade"> | undefined {
  const e = entidades.find((x) => x.id === id);
  if (!e || e.tipo === "pj") return e;
  return (entidades as EntidadeComSocio[]).find((x) => x.tipo === "pj" && x.socio_majoritario_id === e.id) ?? e;
}
