import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { ABERTAS, type Anexo, type Demanda, type Evento, type Pessoa, type Situacao } from "./tipos";

// Quem vê o quê é o banco que decide (fn_demanda_visivel): a lista traz só o
// que o login enxerga, sem filtro de papel aqui.

const BUCKET = "demandas";

export function invalidarDemandas(id?: string) {
  queryClient.invalidateQueries({ queryKey: ["demandas"] });
  queryClient.invalidateQueries({ queryKey: ["demandas_minhas"] });
  if (id) {
    queryClient.invalidateQueries({ queryKey: ["demanda_eventos", id] });
    queryClient.invalidateQueries({ queryKey: ["demanda_anexos", id] });
  }
}

export function useDemandas() {
  return useQuery({
    queryKey: ["demandas"],
    queryFn: () => fetchAll<Demanda>((de, ate) => supabase.from("demanda").select("*").order("created_at", { ascending: false }).order("id").range(de, ate)),
  });
}

// Badge do menu: abertas de que sou responsável.
export function useMinhasAbertas() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["demandas_minhas", userId],
    enabled: !!userId,
    refetchInterval: 120_000,
    queryFn: async () => {
      const { count, error } = await supabase.from("demanda").select("id", { count: "exact", head: true })
        .eq("responsavel_id", userId!).in("situacao", ABERTAS);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function usePessoas() {
  return useQuery({
    queryKey: ["demanda_pessoas"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_pessoas_demanda");
      if (error) throw error;
      return (data ?? []) as Pessoa[];
    },
  });
}

export function useEventos(id: string | undefined) {
  return useQuery({
    queryKey: ["demanda_eventos", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from("demanda_evento").select("*").eq("demanda_id", id!).order("created_at").order("id");
      if (error) throw error;
      return data as Evento[];
    },
  });
}

export function useAnexos(id: string | undefined) {
  return useQuery({
    queryKey: ["demanda_anexos", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from("demanda_anexo").select("*").eq("demanda_id", id!).order("created_at").order("id");
      if (error) throw error;
      return data as Anexo[];
    },
  });
}

// O erro do trigger já vem em português ("Funcionário só muda a situação…"): vai cru.
const avisar = (e: Error) => toast.error(e.message);

export function useMudarSituacao() {
  return useMutation({
    mutationFn: async ({ id, situacao }: { id: string; situacao: Situacao }) => {
      const { error } = await supabase.from("demanda").update({ situacao }).eq("id", id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => invalidarDemandas(id),
    onError: avisar,
  });
}

export function useComentar(id: string) {
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (texto: string) => {
      const { error } = await supabase.from("demanda_evento").insert({ demanda_id: id, tipo: "comentario", texto: texto.trim(), autor_id: userId });
      if (error) throw error;
    },
    onSuccess: () => invalidarDemandas(id),
    onError: avisar,
  });
}

// Nome do arquivo no caminho: só o que o storage aceita sem surpresa.
const nomeSeguro = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_").slice(-80);

export function useAnexar(id: string) {
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (arquivos: File[]) => {
      for (const f of arquivos) {
        const caminho = `${id}/${crypto.randomUUID()}-${nomeSeguro(f.name)}`;
        const up = await supabase.storage.from(BUCKET).upload(caminho, f, { contentType: f.type || undefined });
        if (up.error) throw new Error(`${f.name}: ${up.error.message}`);
        const { error } = await supabase.from("demanda_anexo").insert({
          demanda_id: id, caminho, nome: f.name, tipo_mime: f.type || null, tamanho: f.size, enviado_por: userId,
        });
        if (error) {
          await supabase.storage.from(BUCKET).remove([caminho]);
          throw error;
        }
      }
    },
    onSuccess: () => invalidarDemandas(id),
    onError: avisar,
  });
}

export function useRemoverAnexo(id: string) {
  return useMutation({
    mutationFn: async (a: Anexo) => {
      // A policy que recusa delete não dá erro: volta zero linhas.
      const { data, error } = await supabase.from("demanda_anexo").delete().eq("id", a.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem enviou o anexo ou a ContMax pode removê-lo.");
      await supabase.storage.from(BUCKET).remove([a.caminho]);
    },
    onSuccess: () => invalidarDemandas(id),
    onError: avisar,
  });
}

export async function abrirAnexo(a: Anexo) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.caminho, 60);
  if (error) return toast.error(error.message);
  window.open(data.signedUrl, "_blank", "noopener");
}
