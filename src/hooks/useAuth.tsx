import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Enums } from "@/integrations/supabase/types";

export type Papel = Enums<"papel_usuario">;

// `somenteLeitura`: todo login que não é admin — o operador (9039, antes o consulta
// de 9036/9037) vê tudo e não escreve nada.
// A tela esconde o que ele não pode fazer; quem garante é o banco (RLS e as guardas).
type Auth = {
  session: Session | null;
  loading: boolean;
  userId: string | null;
  papel: Papel | null;
  somenteLeitura: boolean;
};
const Ctx = createContext<Auth>({ session: null, loading: true, userId: null, papel: null, somenteLeitura: false });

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

  return (
    <Ctx.Provider value={{ session, loading: loading || !papelLido, userId, papel, somenteLeitura: papel !== "admin" }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
