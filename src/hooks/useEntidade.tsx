import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase, type Tables } from "@/integrations/supabase/client";

type Ctx = { entidades: Tables<"entidade">[]; entidadeId: string; setEntidadeId: (id: string) => void };
const EntidadeCtx = createContext<Ctx>({ entidades: [], entidadeId: "", setEntidadeId: () => {} });

const KEY = "dexgold.entidade";

// Seletor de entidade vale para o app inteiro: PF do sócio e PJs nunca viram um caixa só.
export function EntidadeProvider({ children }: { children: ReactNode }) {
  const [entidadeId, setId] = useState(() => localStorage.getItem(KEY) ?? "");
  const { data: entidades = [] } = useQuery({
    queryKey: ["entidades"],
    queryFn: async () => {
      const { data, error } = await supabase.from("entidade").select("*").eq("ativa", true).order("tipo", { ascending: false }).order("nome");
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (entidades.length && !entidades.some((e) => e.id === entidadeId)) {
      setId((entidades.find((e) => e.nome === "Dex Gold") ?? entidades[0]).id);
    }
  }, [entidades, entidadeId]);

  const setEntidadeId = (id: string) => {
    localStorage.setItem(KEY, id);
    setId(id);
  };

  return <EntidadeCtx.Provider value={{ entidades, entidadeId, setEntidadeId }}>{children}</EntidadeCtx.Provider>;
}

export const useEntidade = () => useContext(EntidadeCtx);
