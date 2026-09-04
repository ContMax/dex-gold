import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useContas(entidadeId: string) {
  return useQuery({
    queryKey: ["contas", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("conta").select("*").eq("entidade_id", entidadeId).eq("ativa", true).order("created_at");
      if (error) throw error;
      return data;
    },
  });
}

export function useCategorias() {
  return useQuery({
    queryKey: ["categorias"],
    queryFn: async () => {
      const { data, error } = await supabase.from("categoria").select("*").order("codigo");
      if (error) throw error;
      return data;
    },
  });
}

export function useTeores() {
  return useQuery({
    queryKey: ["teores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teor").select("*").order("ordem");
      if (error) throw error;
      return data;
    },
  });
}
