import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Plus, Repeat } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { rotuloEntidade } from "@/lib/entidade";
import { data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDemandas, usePessoas } from "./useDemandas";
import DemandaDialog, { SituacaoDemanda } from "./DemandaDialog";
import DemandasFixas from "./DemandasFixas";
import CheckConcluir from "./CheckConcluir";
import { ABERTAS, atrasada, corPrioridade, ordenar, rotuloPrioridade, rotuloSituacao, SITUACOES, type Demanda } from "./tipos";

// Módulo de demandas (9046). Atravessa as empresas: quem distribui trabalho
// olha tudo de uma vez, então a tela tem filtro próprio de empresa em vez de
// seguir o seletor do cabeçalho.

type Aba = "minhas" | "todas" | "fixas";
const TODAS = "__todas";
const INTERNA = "__interna";
const NINGUEM = "__ninguem";

const lembrar = (chave: string, valor: string) => { try { localStorage.setItem(chave, valor); } catch { /* sem storage, sem memória */ } };
const lembrado = <T extends string>(chave: string, padrao: T): T => { try { return (localStorage.getItem(chave) as T) || padrao; } catch { return padrao; } };

export default function Demandas() {
  const { papel, userId } = useAuth();
  const { entidades, entidadeId } = useEntidade();
  const demandas = useDemandas();
  const pessoas = usePessoas();
  const funcionario = papel === "funcionario";
  const ehContmax = papel === "admin" || papel === "operador";
  const podeCriar = ehContmax || papel === "dono";

  const [aba, setAba] = useState<Aba>(() => {
    if (funcionario) return "minhas";
    const a = lembrado<Aba>("demandas.aba", "minhas");
    return a === "fixas" && !ehContmax ? "minhas" : a;
  });
  const fixas = aba === "fixas";
  const [busca, setBusca] = useState("");
  const [empresa, setEmpresa] = useState(TODAS);
  const [resp, setResp] = useState(TODAS);
  const [situacao, setSituacao] = useState("abertas");
  const [aberta, setAberta] = useState<Demanda | "nova" | null>(null);

  // Vindo do sino: /demandas?abrir=<id> abre a demanda e limpa o parâmetro.
  const [params, setParams] = useSearchParams();
  const abrir = params.get("abrir");
  useEffect(() => {
    if (!abrir || !demandas.data) return;
    const d = demandas.data.find((x) => x.id === abrir);
    if (d) setAberta(d);
    else toast.error("Demanda não encontrada.");
    setParams((p) => { p.delete("abrir"); return p; }, { replace: true });
  }, [abrir, demandas.data, setParams]);

  const nomeEmpresa = (id: string | null) => {
    if (!id) return "Interna";
    const e = entidades.find((x) => x.id === id);
    return e ? rotuloEntidade(e) : "—";
  };
  const nomePessoa = (id: string | null) => (id ? pessoas.data?.find((p) => p.id === id)?.nome ?? "—" : "Sem responsável");

  // "Minhas" do funcionário é tudo o que ele vê (o banco já recortou).
  const base = useMemo(() => {
    const todas = demandas.data ?? [];
    const termo = busca.trim().toLowerCase();
    return todas.filter((d) =>
      (aba === "todas" || funcionario || d.responsavel_id === userId) &&
      (empresa === TODAS || (empresa === INTERNA ? !d.entidade_id : d.entidade_id === empresa)) &&
      (resp === TODAS || (resp === NINGUEM ? !d.responsavel_id : d.responsavel_id === resp)) &&
      (!termo || d.titulo.toLowerCase().includes(termo) || (d.descricao ?? "").toLowerCase().includes(termo)),
    );
  }, [demandas.data, aba, funcionario, userId, empresa, resp, busca]);

  const lista = base
    .filter((d) => (situacao === "abertas" ? ABERTAS.includes(d.situacao) : situacao === TODAS || d.situacao === situacao))
    .sort(ordenar);

  const abertas = base.filter((d) => ABERTAS.includes(d.situacao));
  const atrasadas = abertas.filter(atrasada).length;
  const empresasDoFiltro = Array.from(new Set((demandas.data ?? []).map((d) => d.entidade_id)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina">Demandas</h1>
        {podeCriar && !fixas && (
          <Button onClick={() => setAberta("nova")}><Plus className="size-4" aria-hidden />Nova demanda</Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!funcionario && (
          <Segmento
            rotulo="Quais demandas"
            valor={aba}
            opcoes={ehContmax ? [["minhas", "Minhas"], ["todas", "Todas"], ["fixas", "Fixas"]] : [["minhas", "Minhas"], ["todas", "Todas"]]}
            onChange={(v) => { setAba(v); lembrar("demandas.aba", v); }}
          />
        )}
        {!fixas && <div className="ml-auto text-sm tabular-nums text-muted-foreground" aria-live="polite">
          <b className="text-foreground">{abertas.length}</b> {abertas.length === 1 ? "aberta" : "abertas"}
          {atrasadas > 0 && <> · <b className="text-rose-700 dark:text-rose-400">{atrasadas} {atrasadas === 1 ? "atrasada" : "atrasadas"}</b></>}
        </div>}
      </div>

      {!fixas && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Input aria-label="Buscar" placeholder="Buscar no título ou descrição" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <Select value={empresa} onValueChange={setEmpresa}>
          <SelectTrigger aria-label="Empresa"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas as empresas</SelectItem>
            {empresasDoFiltro.includes(null) && <SelectItem value={INTERNA}>Interna (ContMax)</SelectItem>}
            {entidades.filter((e) => empresasDoFiltro.includes(e.id)).map((e) => <SelectItem key={e.id} value={e.id}>{rotuloEntidade(e)}</SelectItem>)}
          </SelectContent>
        </Select>
        {aba === "todas" && !funcionario ? (
          <Select value={resp} onValueChange={setResp}>
            <SelectTrigger aria-label="Responsável"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todos os responsáveis</SelectItem>
              <SelectItem value={NINGUEM}>Sem responsável</SelectItem>
              {(pessoas.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : <div className="hidden lg:block" />}
        <Select value={situacao} onValueChange={setSituacao}>
          <SelectTrigger aria-label="Situação"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="abertas">Abertas</SelectItem>
            {SITUACOES.map((s) => <SelectItem key={s} value={s}>{rotuloSituacao[s]}</SelectItem>)}
            <SelectItem value={TODAS}>Todas as situações</SelectItem>
          </SelectContent>
        </Select>
      </div>}

      {demandas.error && <p className="text-sm text-destructive">{demandas.error.message}</p>}

      {fixas ? (
        <DemandasFixas demandas={demandas.data ?? []} empresa={nomeEmpresa} responsavel={nomePessoa} onAbrirDemanda={setAberta} />
      ) : (
        <div className="rounded-md border bg-background">
          {/* Celular: a caixa de concluir tem a área dela (44px); o resto da linha abre a demanda. */}
          <ul className="divide-y md:hidden">
            {demandas.isLoading && <li className="p-4 text-center text-sm text-muted-foreground">Carregando…</li>}
            {!demandas.isLoading && lista.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                {aba === "minhas" ? "Nenhuma demanda com você." : "Nenhuma demanda com estes filtros."}
              </li>
            )}
            {lista.map((d) => (
              <li key={d.id} className="flex items-start gap-1 py-1 pl-1 pr-3">
                <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                  <CheckConcluir demanda={d} className="size-5" />
                </label>
                <button type="button" onClick={() => setAberta(d)}
                  className="min-w-0 flex-1 rounded-md py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-start justify-between gap-3">
                    <span className={cn("min-w-0 break-words font-medium leading-snug", d.situacao === "concluida" && "text-muted-foreground line-through")}>
                      {d.titulo}
                      {d.modelo_id && <Repeat className="ml-1.5 inline size-3.5 text-muted-foreground" aria-label="Demanda fixa" />}
                    </span>
                    <span className="shrink-0"><SituacaoDemanda situacao={d.situacao} /></span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    <span className={cn("tabular-nums", atrasada(d) && "font-medium text-rose-700 dark:text-rose-400")}>
                      {d.prazo ? `${atrasada(d) ? "Atrasada, era para" : "Prazo"} ${fmtData(d.prazo)}` : "Sem prazo"}
                    </span>
                    {" · "}{nomeEmpresa(d.entidade_id)}
                    {!funcionario && <>{" · "}{nomePessoa(d.responsavel_id)}</>}
                    {" · "}<span className={corPrioridade[d.prioridade]}>{rotuloPrioridade[d.prioridade]}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10"><span className="sr-only">Feita</span></TableHead>
                <TableHead>Prazo</TableHead>
                <TableHead>Título</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead>Prioridade</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {demandas.isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
              {!demandas.isLoading && lista.length === 0 && (
                <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  {aba === "minhas" ? "Nenhuma demanda com você." : "Nenhuma demanda com estes filtros."}
                </TableCell></TableRow>
              )}
              {lista.map((d) => (
                <TableRow key={d.id} className="cursor-pointer" onClick={() => setAberta(d)}>
                  <TableCell className="w-10 pr-0"><CheckConcluir demanda={d} /></TableCell>
                  <TableCell className={cn("whitespace-nowrap tabular-nums", atrasada(d) ? "font-medium text-rose-700 dark:text-rose-400" : "")}>
                    {d.prazo ? fmtData(d.prazo) : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className={cn("font-medium", d.situacao === "concluida" && "text-muted-foreground line-through")}>
                    {d.titulo}
                    {d.modelo_id && <Repeat className="ml-1.5 inline size-3.5 text-muted-foreground" aria-label="Demanda fixa" />}
                  </TableCell>
                  <TableCell className="text-sm">{nomeEmpresa(d.entidade_id)}</TableCell>
                  <TableCell className="text-sm">{nomePessoa(d.responsavel_id)}</TableCell>
                  <TableCell className={cn("text-sm", corPrioridade[d.prioridade])}>{rotuloPrioridade[d.prioridade]}</TableCell>
                  <TableCell><SituacaoDemanda situacao={d.situacao} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        </div>
      )}

      {aberta && (
        <DemandaDialog
          key={aberta === "nova" ? "nova" : aberta.id}
          demanda={aberta === "nova" ? null : aberta}
          entidadePadrao={empresa !== TODAS && empresa !== INTERNA ? empresa : entidadeId || null}
          onClose={() => setAberta(null)}
        />
      )}
    </div>
  );
}

function Segmento<T extends string>({ rotulo, valor, opcoes, onChange }: { rotulo: string; valor: T; opcoes: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="inline-flex rounded-md border bg-background p-0.5">
      {opcoes.map(([v, r]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={valor === v}
          onClick={() => onChange(v)}
          className={cn(
            "rounded px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:px-4 [@media(pointer:coarse)]:py-2.5",
            valor === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {r}
        </button>
      ))}
    </div>
  );
}
