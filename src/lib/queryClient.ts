import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

// Depois de uma baixa/conciliação/compra/venda, tudo que deriva de dinheiro muda junto.
export function invalidarFinanceiro() {
  for (const k of ["lancamentos", "aging", "saldo_conta", "painel", "projecao", "capital", "conciliacao", "alertas", "compras", "vendas", "pf"]) {
    queryClient.invalidateQueries({ queryKey: [k] });
  }
}
