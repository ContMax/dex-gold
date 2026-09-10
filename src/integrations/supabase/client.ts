import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

// Chaves padrão do `supabase start` — constantes públicas do CLI, iguais em toda
// máquina. Só servem para o stack local.
const LOCAL_URL = "http://127.0.0.1:54321";
const LOCAL_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

/**
 * Resolve URL e chave, e **falha alto quando a configuração está errada**.
 *
 * Antes, um `?? LOCAL_URL` silencioso mandava qualquer build mal configurado para
 * o stack local. O sintoma era o pior possível: o app carregava, não mostrava
 * nada, e não dizia por quê. O caso real que motivou isto foi um `.env` com as
 * variáveis sem o prefixo `VITE_` — o Vite só injeta o que começa com `VITE_`,
 * então elas simplesmente não existiam em tempo de execução.
 *
 * Em `dev`, cair no local continua sendo o comportamento útil (permite clonar e
 * rodar sem `.env`), mas agora avisa. Em build de produção, é erro.
 */
function resolverConfig(): { url: string; anonKey: string } {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (url && anonKey) return { url, anonKey };

  const faltando = [!url && "VITE_SUPABASE_URL", !anonKey && "VITE_SUPABASE_ANON_KEY"].filter(
    Boolean,
  ) as string[];

  if (import.meta.env.PROD) {
    throw new Error(
      `Supabase não configurado: falta ${faltando.join(" e ")}. ` +
        "Defina no .env do ambiente (ou nos secrets do build). " +
        "Lembre do prefixo VITE_ — sem ele o Vite não injeta a variável no bundle.",
    );
  }

  console.warn(
    `[supabase] ${faltando.join(" e ")} ausente(s) — usando o stack local em ${LOCAL_URL}. ` +
      "Se a intenção era apontar para um projeto remoto, confira o prefixo VITE_ no .env.",
  );
  return { url: url ?? LOCAL_URL, anonKey: anonKey ?? LOCAL_ANON_KEY };
}

const { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY } = resolverConfig();

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type Views<T extends keyof Database["public"]["Views"]> =
  Database["public"]["Views"][T]["Row"];
export type Enums<T extends keyof Database["public"]["Enums"]> = Database["public"]["Enums"][T];
