import { useEffect, useRef, type CSSProperties } from "react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { empresaDaMarca, rotuloEntidade, rotuloEntidadeCompleto } from "@/lib/entidade";
import { cn } from "@/lib/utils";
import { marca, marcaDaEmpresa } from "@/client/marca";
import { menu, pode } from "@/client/acesso";
import { useMinhasAbertas } from "@/client/demandas/useDemandas";
import Notificacoes from "@/client/demandas/Notificacoes";

const FORA_DA_PF = ["/conciliacao", "/compras", "/vendas"];

export default function Layout() {
  const { session, papel, somenteLeitura } = useAuth();
  // Quem só lê (dono) começa pelo Dashboard, não pelo Painel de operação.
  const { data: minhasAbertas } = useMinhasAbertas();
  const { entidades, entidadeId, setEntidadeId } = useEntidade();
  // Pessoa física (17/11/2026): sem Conciliação, Compras e Vendas — o extrato e a
  // fatura do cartão entram por Pagar / Receber → A classificar; os gastos ficam no Painel.
  const ehPF = entidades.find((e) => e.id === entidadeId)?.tipo === "pf";
  const rotas = menu
    .filter((r) => pode(papel, r.papeis) && !(ehPF && FORA_DA_PF.includes(r.to)))
    .map((r) => (r.to === "/" && somenteLeitura ? { ...r, label: "Dashboard" } : r));
  const { pathname } = useLocation();
  // Compras tem ~13 colunas: usa mais largura para não rolar para o lado.
  const larga = pathname === "/compras";
  const largura = larga ? "max-w-[1800px]" : "max-w-7xl";
  const foraDaPf = ehPF && FORA_DA_PF.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const navRef = useRef<HTMLElement>(null);
  // O cabeçalho veste a marca da empresa escolhida (src/client/marca.ts). Numa PF,
  // a da empresa de que ela é sócia majoritária (9028): Laura na L'Femme.
  const empresa = marcaDaEmpresa(empresaDaMarca(entidades, entidadeId)?.documento);
  const t = empresa.tema;
  const tema = {
    "--cab-fundo": t.fundo, "--cab-texto": t.texto, "--cab-suave": t.suave, "--cab-destaque": t.destaque,
    "--cab-veu-ativo": t.veuAtivo, "--cab-veu-hover": t.veuHover, "--cab-borda": t.borda,
  } as CSSProperties;

  // O menu é uma faixa rolável quando não cabe: a tela atual não pode ficar escondida
  // fora da faixa depois de navegar.
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <div className="min-h-screen bg-muted/30 print:bg-white">
      {/* A faixa tem a cor exata do fundo da logo da empresa escolhida — grafite na VO,
          rosa na L'Femme —, para a logo se fundir a ela sem virar "caixa". Trocar de
          empresa troca a faixa: é o aviso mais difícil de ignorar de onde se está lançando. */}
      <header style={tema} className="bg-[var(--cab-fundo)] text-[color:var(--cab-texto)] transition-colors duration-300 motion-reduce:transition-none print:hidden">
        {/* Sempre duas linhas: marca + entidade + sair em cima, menu embaixo. Numa linha só
            os 8 itens + seletor + e-mail passam de 1.280px e a página ganhava rolagem
            horizontal. O menu rola dentro da própria faixa se não couber. */}
        <div className={cn("mx-auto flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3", largura)}>
          <NavLink
            to="/"
            className="flex shrink-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--cab-destaque)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--cab-fundo)]"
            aria-label={`${empresa.nome} — Painel`}
          >
            <span className="h-9 w-9 overflow-hidden">
              {/* `key`: a logo nova entra com um fade curto em vez de trocar seca. */}
              <img key={empresa.logo} src={empresa.logo} alt="" width={782} height={782} className="h-full w-full scale-[1.04] duration-300 animate-in fade-in motion-reduce:animate-none" />
            </span>
            <span className="hidden whitespace-nowrap font-marca text-xl font-semibold leading-none sm:inline">{empresa.nome}</span>
          </NavLink>
          <nav
            ref={navRef}
            aria-label="Principal"
            className="order-last -mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {rotas.map((r) => (
              <NavLink
                key={r.to}
                to={r.to}
                end={r.to === "/"}
                className={({ isActive }) =>
                  cn(
                    "shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--cab-destaque)] [@media(pointer:coarse)]:py-2.5",
                    isActive
                      ? "bg-[var(--cab-veu-ativo)] text-[color:var(--cab-texto)] shadow-[inset_0_-2px_0_0_var(--cab-destaque)]"
                      : "text-[color:var(--cab-suave)] hover:bg-[var(--cab-veu-hover)] hover:text-[color:var(--cab-texto)]",
                  )
                }
              >
                {r.label}
                {r.to === "/demandas" && !!minhasAbertas && (
                  <span className="ml-1.5 rounded-full bg-[var(--cab-destaque)] px-1.5 py-px text-[11px] font-semibold tabular-nums text-[color:var(--cab-fundo)]" aria-label={`${minhasAbertas} abertas com você`}>
                    {minhasAbertas}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-3 sm:flex-none">
            <Notificacoes />
            <Select value={entidadeId} onValueChange={setEntidadeId}>
              <SelectTrigger aria-label="Entidade" className="w-full min-w-0 border-[color:var(--cab-borda)] bg-[var(--cab-veu-hover)] text-[color:var(--cab-texto)] ring-offset-[color:var(--cab-fundo)] hover:bg-[var(--cab-veu-ativo)] focus:ring-[color:var(--cab-destaque)] sm:w-64 [&>svg]:opacity-70"><SelectValue placeholder="Entidade" /></SelectTrigger>
              <SelectContent>
                {entidades.map((e) => (
                  <SelectItem key={e.id} value={e.id} title={rotuloEntidadeCompleto(e)}>{rotuloEntidade(e)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="hidden min-w-0 truncate text-xs text-[color:var(--cab-suave)] lg:inline">{session?.user.email}</span>
            <Button variant="ghost" size="icon" aria-label="Sair" className="shrink-0 text-[color:var(--cab-suave)] ring-offset-[color:var(--cab-fundo)] hover:bg-[var(--cab-veu-ativo)] hover:text-[color:var(--cab-texto)] focus-visible:ring-[color:var(--cab-destaque)]" title={`Sair (${session?.user.email ?? ""})`} onClick={() => supabase.auth.signOut()}><LogOut /></Button>
          </div>
        </div>
      </header>
      <main className={cn("mx-auto px-4 py-6 print:max-w-none print:p-0", largura)}>
        {foraDaPf ? <Navigate to="/" replace /> : <Outlet />}
      </main>
      <footer className={cn("mx-auto flex items-center justify-end gap-2 px-4 pb-6 opacity-70 print:hidden", largura)}>
        <span className="font-apoio text-[11px] uppercase tracking-[0.2em] text-muted-foreground">powered by</span>
        <img src={marca.logoPlataforma} alt={marca.plataforma} width={900} height={173} className="h-[18px] w-auto" />
      </footer>
    </div>
  );
}
