import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Buscar um cadastro, ou criar na hora sem perder o contexto.
 *
 * O que existia antes na tela de compra e motivou este componente: um link
 * "Cadastrar novo CPF" que **trocava o bloco inteiro** por outro formulário — a
 * busca sumia —, uma lista de resultados sempre visível ocupando espaço mesmo
 * sem consulta, e nenhuma indicação de quem estava selecionado depois que a
 * lista rolava.
 *
 * Aqui: a lista só aparece quando há o que mostrar, o selecionado vira uma
 * linha de resumo com botão de trocar, e cadastrar é um diálogo por cima — a
 * busca continua onde estava.
 *
 * Não usa o `command` do shadcn de propósito: ele exige a dependência `cmdk`, e
 * `src/components/ui/` tem só dez primitivos por decisão do projeto. Navegação
 * por teclado é feita à mão logo abaixo, e é pouco código.
 */
export type ItemBusca = {
  id: string;
  /** Linha principal — o nome. */
  titulo: string;
  /** Linha secundária, alinhada à direita — documento, código. */
  detalhe?: string | null;
};

type Props = {
  /** Rótulo do campo, e do que se cadastra: "vendedor", "fornecedor". */
  label: string;
  placeholder?: string;
  /** O que a busca devolve. Quem chama controla a consulta pelo `termo`. */
  itens: ItemBusca[];
  carregando?: boolean;
  /** Item selecionado, ou null. */
  selecionado: ItemBusca | null;
  onSelecionar: (item: ItemBusca | null) => void;
  /** Chamado com o termo digitado, para quem chama refazer a consulta. */
  onBuscar: (termo: string) => void;
  /** Abre o cadastro rápido com o que foi digitado. Sem isto, não há opção de criar. */
  onCriar?: (termoDigitado: string) => void;
  desabilitado?: boolean;
  /** Texto de apoio abaixo do campo. */
  ajuda?: ReactNode;
};

export function BuscaCadastro({
  label,
  placeholder,
  itens,
  carregando,
  selecionado,
  onSelecionar,
  onBuscar,
  onCriar,
  desabilitado,
  ajuda,
}: Props) {
  const [termo, setTermo] = useState("");
  const [aberto, setAberto] = useState(false);
  const [cursor, setCursor] = useState(0);
  const caixaRef = useRef<HTMLDivElement>(null);

  // A opção de cadastrar é a última da lista, e só existe quando há algo
  // digitado — cadastrar "nada" não faz sentido.
  const podeCriar = !!onCriar && termo.trim().length > 0;
  const totalOpcoes = itens.length + (podeCriar ? 1 : 0);

  useEffect(() => setCursor(0), [termo]);

  // Fechar ao clicar fora. Sem isto a lista fica pendurada na tela.
  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (caixaRef.current && !caixaRef.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  function escolher(i: number) {
    if (podeCriar && i === itens.length) {
      onCriar?.(termo.trim());
      setAberto(false);
      return;
    }
    const item = itens[i];
    if (!item) return;
    onSelecionar(item);
    setAberto(false);
    setTermo("");
  }

  function teclado(e: React.KeyboardEvent) {
    if (!aberto && (e.key === "ArrowDown" || e.key === "Enter")) {
      setAberto(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, totalOpcoes - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      escolher(cursor);
    } else if (e.key === "Escape") {
      setAberto(false);
    }
  }

  // Selecionado: some a busca e fica o resumo. É o que faltava — antes não dava
  // para saber quem estava escolhido depois de rolar a lista.
  if (selecionado) {
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {/* `text-primary` e não `text-success`: as famílias semânticas
                (success/warning/danger) só existem no repo base por enquanto —
                aqui a classe não seria gerada e o ícone sairia sem cor, calado. */}
            <Check className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate text-sm font-medium">{selecionado.titulo}</span>
            {selecionado.detalhe && (
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {selecionado.detalhe}
              </span>
            )}
          </div>
          {!desabilitado && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 px-2"
              onClick={() => {
                onSelecionar(null);
                setTermo("");
                onBuscar("");
              }}
            >
              <X className="mr-1 h-3.5 w-3.5" />
              Trocar
            </Button>
          )}
        </div>
        {ajuda}
      </div>
    );
  }

  return (
    <div className="space-y-1" ref={caixaRef}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder={placeholder ?? `Buscar ${label}`}
          value={termo}
          disabled={desabilitado}
          onChange={(e) => {
            setTermo(e.target.value);
            onBuscar(e.target.value);
            setAberto(true);
          }}
          onFocus={() => setAberto(true)}
          onKeyDown={teclado}
        />
      </div>

      {aberto && (carregando || totalOpcoes > 0) && (
        <div className="max-h-56 overflow-auto rounded-md border bg-background shadow-sm">
          {carregando && <div className="px-3 py-2 text-sm text-muted-foreground">Buscando…</div>}

          {!carregando &&
            itens.map((item, i) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setCursor(i)}
                onClick={() => escolher(i)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm",
                  cursor === i && "bg-accent",
                )}
              >
                <span className="truncate">{item.titulo}</span>
                {item.detalhe && (
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {item.detalhe}
                  </span>
                )}
              </button>
            ))}

          {!carregando && itens.length === 0 && !podeCriar && (
            <div className="px-3 py-2 text-sm text-muted-foreground">Nada encontrado.</div>
          )}

          {/* Cadastrar é a última opção, e não um link que troca a tela. */}
          {!carregando && podeCriar && (
            <button
              type="button"
              onMouseEnter={() => setCursor(itens.length)}
              onClick={() => escolher(itens.length)}
              className={cn(
                "flex w-full items-center gap-2 border-t px-3 py-2 text-left text-sm font-medium",
                cursor === itens.length && "bg-accent",
              )}
            >
              <Plus className="h-4 w-4" />
              Cadastrar <span className="font-mono">{termo.trim()}</span>
            </button>
          )}
        </div>
      )}

      {ajuda}
    </div>
  );
}
