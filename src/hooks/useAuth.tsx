import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Enums } from "@/integrations/supabase/types";

export type Papel = Enums<"papel_usuario">;

// Quatro papéis (9044/9045):
//   admin       — ContMax: tudo, inclusive Cadastros.
//   operador    — ContMax: grava o financeiro, menos Cadastros.
//   dono        — sócio do cliente: lê o financeiro.
//   funcionario — funcionário do cliente: só demandas.
// `somenteLeitura`: quem não grava no financeiro (dono e funcionário).
// A tela esconde o que ele não pode fazer; quem garante é o banco (RLS e as guardas).
type Auth = {
  session: Session | null;
  loading: boolean;
  userId: string | null;
  papel: Papel | null;
  ehAdmin: boolean;
  somenteLeitura: boolean;
};
const Ctx = createContext<Auth>({ session: null, loading: true, userId: null, papel: null, ehAdmin: false, somenteLeitura: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [papel, setPapel] = useState<Papel | null>(null);
  const [papelLido, setPapelLido] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    // Nada de chamada ao supabase dentro do callback: o lock de auth ainda está
    // preso e a primeira query fica pendente para sempre. setTimeout tira do caminho.
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setTimeout(() => setSession(s), 0); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;

  // O papel vem da própria linha em `usuario` (a policy usuario_sel deixa cada um ler a sua).
  useEffect(() => {
    if (!userId) {
      setPapel(null);
      setPapelLido(!loading);
      return;
    }
    let vivo = true;
    setPapelLido(false);
    supabase.from("usuario").select("papel").eq("id", userId).maybeSingle().then(({ data }) => {
      if (!vivo) return;
      setPapel(data?.papel ?? null);
      setPapelLido(true);
    });
    return () => { vivo = false; };
  }, [userId, loading]);

  const ehAdmin = papel === "admin";
  const somenteLeitura = !(ehAdmin || papel === "operador");

  return (
    <Ctx.Provider value={{ session, loading: loading || !papelLido, userId, papel, ehAdmin, somenteLeitura }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
