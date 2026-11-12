import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useCategorias } from "@/hooks/useCadastros";
import type { Database } from "@/integrations/supabase/types";

// Dados da pessoa física (9059/9060): entrou/saiu, por categoria, contas do mês.
// Tudo somado no banco (fn_pf_resumo); a tela só desenha.

export type ResumoPf = {
  entrou: number;
  saiu: number;
  entre_contas_entrou: number;
  entre_contas_saiu: number;
  a_classificar: { entradas_qtd: number; entradas: number; saidas_qtd: number; saidas: number };
  categorias: { categoria_id: string | null; codigo: string | null; nome: string | null; natureza: "pagar" | "receber"; total: number; qtd: number }[];
  contas: { conta_id: string; nome: string; extrato_ate: string | null }[];
};

export function useResumoPf(entidadeId: string, de: string | null, ate: string | null) {
  return useQuery({
    queryKey: ["pf", "resumo", entidadeId, de, ate],
    enabled: !!entidadeId && !!de && !!ate,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_pf_resumo", { p_entidade: entidadeId, p_de: de!, p_ate: ate! });
      if (error) throw error;
      return data as unknown as ResumoPf;
    },
  });
}

export type Categoria = Database["public"]["Tables"]["categoria"]["Row"];

/** Categorias que valem para a entidade: as da PF (e as de transferência) ou as da empresa. */
export function categoriasDoEscopo(lista: Categoria[] | undefined, ehPF: boolean) {
  return (lista ?? []).filter((c) => c.ativa && (c.escopo === "ambos" || c.escopo === (ehPF ? "pf" : "pj")));
}

/** Folhas da PF (sem os grupos "6" e "7"), na ordem do código. */
export function useCategoriasPf() {
  const q = useCategorias();
  const folhas = categoriasDoEscopo(q.data, true).filter((c) => c.codigo.includes("."));
  return { ...q, folhas };
}

export type Titulo = Views<"vw_lancamento"> & { fixa: boolean };

// Contas do mês: o que vence no período, sem os gastos que nasceram do extrato
// (esses já estão em "por categoria"). A situação e o saldo vêm da view.
export function useContasDoMes(entidadeId: string, de: string | null, ate: string | null) {
  return useQuery({
    queryKey: ["lancamentos", "pf-contas", entidadeId, de, ate],
    enabled: !!entidadeId && !!de && !!ate,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const marcas = await fetchAll<{ id: string; modelo_id: string | null }>((f, t) =>
        supabase.from("lancamento").select("id, modelo_id")
          .eq("entidade_id", entidadeId).eq("natureza", "pagar").eq("cancelado", false).eq("pelo_extrato", false)
          .gte("vencimento", de!).lte("vencimento", ate!).order("id").range(f, t));
      if (marcas.length === 0) return [] as Titulo[];
      const fixa = new Map(marcas.map((m) => [m.id, !!m.modelo_id]));
      const titulos = await fetchAll<Views<"vw_lancamento">>((f, t) =>
        supabase.from("vw_lancamento").select("*").in("id", [...fixa.keys()]).order("vencimento").order("id").range(f, t));
      return titulos.map((t) => ({ ...t, fixa: fixa.get(t.id!) ?? false }));
    },
  });
}
