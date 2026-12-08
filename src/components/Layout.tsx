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
  const raizRef = useRef<HTMLDivElement>(null);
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
  // Vale para as duas: a faixa do desktop e a barra inferior do celular.
  useEffect(() => {
    raizRef.current?.querySelectorAll('nav [aria-current="page"]').forEach((el) => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
  }, [pathname]);

  return (
    <div ref={raizRef} style={tema} className="min-h-[100dvh] bg-muted/30 print:bg-white">
      {/* A faixa tem a cor exata do fundo da logo da empresa escolhida — grafite na VO,
          rosa na L'Femme —, para a logo se fundir a ela sem virar "caixa". Trocar de
          empresa troca a faixa: é o aviso mais difícil de ignorar de onde se está lançando. */}
      {/* No celular a linha de cima fica presa no topo: trocar de empresa e ver o sino não
          pode exigir voltar ao começo de uma lista longa. */}
      <header className="sticky top-0 z-40 bg-[var(--cab-fundo)] pt-[env(safe-area-inset-top)] text-[color:var(--cab-texto)] transition-colors duration-300 motion-reduce:transition-none md:static print:hidden">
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
            aria-label="Principal"
            className="order-last -mx-4 hidden w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:flex [&::-webkit-scrollbar]:hidden"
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
      <main className={cn("mx-auto px-4 py-5 sm:py-6 print:max-w-none print:p-0", largura)}>
        {foraDaPf ? <Navigate to="/" replace /> : <Outlet />}
      </main>
      <footer className={cn("mx-auto flex items-center justify-end gap-2 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] opacity-70 md:pb-6 print:hidden", largura)}>
        <span className="font-apoio text-[11px] uppercase tracking-[0.2em] text-muted-foreground">powered by</span>
        <img src={marca.logoPlataforma} alt={marca.plataforma} width={900} height={173} className="h-[18px] w-auto" />
      </footer>
      {/* Celular: o menu desce para a mão. Barra fixa embaixo, na cor da empresa, com todos
          os destinos do papel — rola de lado quando passam de cinco, nada vai para trás de
          um botão "Mais" (Regra da Mesma Navegação, DESIGN.md). */}
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-40 flex overflow-x-auto border-t border-[color:var(--cab-borda)] bg-[var(--cab-fundo)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] transition-colors duration-300 [scrollbar-width:none] motion-reduce:transition-none md:hidden print:hidden [&::-webkit-scrollbar]:hidden"
      >
        {rotas.map((r) => (
          <NavLink
            key={r.to}
            to={r.to}
            end={r.to === "/"}
            className={({ isActive }) =>
              cn(
                "relative flex h-14 min-w-[4.5rem] flex-1 shrink-0 flex-col items-center justify-center gap-1 px-2 text-[11px] leading-none transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--cab-destaque)]",
                isActive
                  ? "bg-[var(--cab-veu-ativo)] font-medium text-[color:var(--cab-texto)] shadow-[inset_0_2px_0_0_var(--cab-destaque)]"
                  : "text-[color:var(--cab-suave)] active:bg-[var(--cab-veu-hover)]",
              )
            }
          >
            <span className="relative">
              <r.icone className="size-5" aria-hidden />
              {r.to === "/demandas" && !!minhasAbertas && (
                <span className="absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full bg-[var(--cab-destaque)] px-1 text-center text-[10px] font-semibold leading-4 tabular-nums text-[color:var(--cab-fundo)]" aria-label={`${minhasAbertas} abertas com você`}>
                  {minhasAbertas}
                </span>
              )}
            </span>
            <span className="whitespace-nowrap">{r.curto ?? r.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
