/**
 * Traduz erro do Postgres para uma frase que a operadora entenda.
 *
 * O projeto tem a regra de que erro de trigger vai cru para o toast — as
 * mensagens de trigger já são escritas em português e formatadas em BRL. Mas
 * erro de *constraint* não passa por trigger nenhum: ele chega como
 * `violates foreign key constraint "conta_entidade_id_fkey"`, que não ajuda
 * ninguém.
 *
 * Esta função cobre só esse caso. Quando não reconhece o código, devolve a
 * mensagem original — nunca engole o que o banco disse.
 */
type ErroBanco = { code?: string; message?: string; details?: string | null };

export function mensagemErro(e: unknown, contexto?: string): string {
  const erro = e as ErroBanco;
  const original = erro?.message ?? String(e);

  switch (erro?.code) {
    case "23503": // foreign_key_violation
      return contexto
        ? `Não é possível excluir ${contexto}: existe movimentação ligada a este cadastro — conta, lançamento ou compra. Inative em vez de excluir.`
        : "Não é possível excluir: existe movimentação ligada a este cadastro. Inative em vez de excluir.";
    case "23505": // unique_violation
      return original.includes("documento") || original.includes("cnpj") || original.includes("cpf")
        ? "Já existe um cadastro com este documento."
        : "Já existe um registro com esse valor.";
    case "23514": // check_violation
      return `Algum campo não passou na validação do banco (${erro.message ?? "constraint"}).`;
    case "23502": // not_null_violation
      return "Falta preencher um campo obrigatório.";
    case "42501": // insufficient_privilege — RLS negou
      return "Seu usuário não tem permissão para esta operação.";
    default:
      return original;
  }
}
