import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useMarcarLidas, useNotificacoes } from "./useDemandas";
import type { Notificacao } from "./tipos";

// Sino do cabeçalho (9054): avisos das demandas de que sou responsável ou que
// criei. Clicar no aviso marca como lido e abre a demanda.

export default function Notificacoes() {
  const { data } = useNotificacoes();
  const marcar = useMarcarLidas();
  const navigate = useNavigate();
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painelId = useId();
  const naoLidas = data?.naoLidas ?? 0;
  const avisos = data?.avisos ?? [];

  // Fecha com Esc (devolvendo o foco ao sino) e com clique fora.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!raiz.current?.contains(e.target as Node)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setAberto(false); botao.current?.focus(); } };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("pointerdown", fora); document.removeEventListener("keydown", tecla); };
  }, [aberto]);

  const handleAbrir = (n: Notificacao) => {
    if (!n.lida_em) marcar.mutate([n.id]);
    setAberto(false);
    navigate(`/demandas?abrir=${n.demanda_id}`);
  };

  return (
    <div ref={raiz} className="relative shrink-0">
      <Button
        ref={botao}
        variant="ghost"
        size="icon"
        aria-label={naoLidas ? `Avisos: ${naoLidas} sem ler` : "Avisos"}
        aria-expanded={aberto}
        aria-controls={painelId}
        onClick={() => setAberto((a) => !a)}
        className="relative text-[color:var(--cab-suave)] ring-offset-[color:var(--cab-fundo)] hover:bg-[var(--cab-veu-ativo)] hover:text-[color:var(--cab-texto)] focus-visible:ring-[color:var(--cab-destaque)]"
      >
        <Bell />
        {naoLidas > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-[var(--cab-destaque)] px-1 text-center text-[11px] font-semibold leading-[18px] tabular-nums text-[color:var(--cab-fundo)]" aria-hidden>
            {naoLidas > 99 ? "99+" : naoLidas}
          </span>
        )}
      </Button>

      {aberto && (
        <div
          id={painelId}
          role="dialog"
          aria-label="Avisos"
          className="fixed inset-x-2 top-[calc(4.25rem+env(safe-area-inset-top))] z-50 origin-top overflow-hidden sm:left-auto sm:right-4 sm:w-96 lg:absolute lg:right-0 lg:top-full lg:mt-2 lg:origin-top-right rounded-lg border bg-background text-foreground shadow-lg duration-150 animate-in fade-in zoom-in-95 motion-reduce:animate-none"
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Avisos</h2>
            {naoLidas > 0 && (
              <button type="button" onClick={() => marcar.mutate(undefined)} disabled={marcar.isPending}
                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50">
                Marcar todas como lidas
              </button>
            )}
          </div>
          {avisos.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nada novo por aqui.</p>
          ) : (
            <ul className="max-h-[min(28rem,60dvh)] divide-y overflow-y-auto overscroll-contain">
              {avisos.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => handleAbrir(n)}
                    className="flex w-full gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.lida_em ? "bg-transparent" : "bg-sky-600")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block leading-snug", n.lida_em ? "text-muted-foreground" : "font-medium")}>
                        {!n.lida_em && <span className="sr-only">Não lido: </span>}{n.texto}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {formatDistanceToNow(parseISO(n.created_at), { addSuffix: true, locale: ptBR })}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
