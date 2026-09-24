import { NavLink, Outlet } from "react-router-dom";
import { LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { rotuloEntidade, rotuloEntidadeCompleto } from "@/lib/entidade";
import { cn } from "@/lib/utils";
import { marca } from "@/client/marca";

const rotas = [
  { to: "/", label: "Painel" },
  { to: "/lancamentos", label: "Pagar / Receber" },
  { to: "/conciliacao", label: "Conciliação" },
  { to: "/compras", label: "Compras" },
  { to: "/vendas", label: "Vendas" },
  { to: "/relatorios", label: "Relatórios" },
  { to: "/cadastros", label: "Cadastros" },
];

export default function Layout() {
  const { session } = useAuth();
  const { entidades, entidadeId, setEntidadeId } = useEntidade();

  return (
    <div className="min-h-screen bg-muted/30 print:bg-white">
      <header className="border-b bg-background print:hidden">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3">
          <NavLink to="/" className="flex shrink-0 items-center gap-2.5" aria-label={`${marca.nome} — Painel`}>
            <span className="h-9 w-9 overflow-hidden rounded-md">
              <img src={marca.logoCliente} alt="" width={782} height={782} className="h-full w-full scale-[1.04]" />
            </span>
            <span className="whitespace-nowrap font-marca text-xl font-semibold leading-none text-grafite">{marca.nome}</span>
          </NavLink>
          <nav className="flex gap-2">
            {rotas.map((r) => (
              <NavLink
                key={r.to}
                to={r.to}
                end={r.to === "/"}
                className={({ isActive }) =>
                  cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", isActive ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")
                }
              >
                {r.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <Select value={entidadeId} onValueChange={setEntidadeId}>
              <SelectTrigger className="w-64"><SelectValue placeholder="Entidade" /></SelectTrigger>
              <SelectContent>
                {entidades.map((e) => (
                  <SelectItem key={e.id} value={e.id} title={rotuloEntidadeCompleto(e)}>{rotuloEntidade(e)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="hidden text-xs text-muted-foreground 2xl:inline">{session?.user.email}</span>
            <Button variant="ghost" size="icon" title={`Sair (${session?.user.email ?? ""})`} onClick={() => supabase.auth.signOut()}><LogOut /></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 print:max-w-none print:p-0">
        <Outlet />
      </main>
      <footer className="mx-auto flex max-w-7xl items-center justify-end gap-2 px-4 pb-6 opacity-70 print:hidden">
        <span className="font-apoio text-[10px] uppercase tracking-[0.2em] text-muted-foreground">powered by</span>
        <img src={marca.logoPlataforma} alt={marca.plataforma} width={900} height={173} className="h-[18px] w-auto" />
      </footer>
    </div>
  );
}
