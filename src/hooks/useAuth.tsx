import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type Auth = { session: Session | null; loading: boolean; userId: string | null };
const Ctx = createContext<Auth>({ session: null, loading: true, userId: null });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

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

  return <Ctx.Provider value={{ session, loading, userId: session?.user.id ?? null }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
