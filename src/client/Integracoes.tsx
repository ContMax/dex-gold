import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { format, subDays } from "date-fns";
import { AlertTriangle, ExternalLink, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { queryClient } from "@/lib/queryClient";
import { data as fmtData, hoje } from "@/lib/format";
import { rotuloEntidadeCompleto } from "@/lib/entidade";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { configuracao, listarNotas, urlDeAutorizacao } from "@/client/bling";
import { ImportacaoAutomatica } from "@/client/ImportacaoAutomatica";

// Aba Integrações de Cadastros. Uma conta Bling por empresa (9031): a tela mostra a
// situação de cada uma e manda o admin ao Bling para autorizar. Token nunca chega aqui.

type Estado = "sem_app" | "desconectado" | "conectado" | "reautorizar";

const estados: Record<Estado, { label: string; cls: string }> = {
  sem_app: { label: "Aplicativo pendente", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  desconectado: { label: "Não conectado", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  conectado: { label: "Conectado", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  reautorizar: { label: "Reautorizar", cls: "bg-amber-100 text-amber-800 border-amber-200" },
};

type Teste = { notas: number; em: Date } | { erro: string; em: Date };

export default function IntegracoesBling() {
  const { entidades, entidadeId } = useEntidade();
  const selecionada = entidades.find((e) => e.id === entidadeId);
  const [params, setParams] = useSearchParams();
  const [testes, setTestes] = useState<Record<string, Teste>>({});
  const [testando, setTestando] = useState<string | null>(null);

  const situacao = useQuery({
    queryKey: ["bling-situacao"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_bling_situacao");
      if (error) throw error;
      return data;
    },
  });
  // Uma entidade de cada vez: só a conexão da empresa escolhida no seletor do topo.
  const linhas = (situacao.data ?? []).filter((s) => s.entidade_id === entidadeId);
  const ids = linhas.map((s) => s.entidade_id!);

  const config = useQuery({
    queryKey: ["bling-configuracao", ids],
    enabled: ids.length > 0,
    queryFn: () => configuracao(ids),
  });

  // O Bling devolve o navegador para cá com ?bling=conectado|recusado|erro.
  useEffect(() => {
    const r = params.get("bling");
    if (!r) return;
    const nome = entidades.find((e) => e.id === params.get("entidade"))?.nome ?? "a empresa";
    if (r === "conectado") toast.success(`Bling conectado para ${nome}.`);
    else toast.error(`Bling não conectado para ${nome}: ${params.get("motivo") ?? "sem motivo informado."}`);
    queryClient.invalidateQueries({ queryKey: ["bling-situacao"] });
    setParams({ aba: "integracoes" }, { replace: true });
  }, [params, setParams, entidades]);

  const conectar = useMutation({
    mutationFn: urlDeAutorizacao,
    onSuccess: (url) => window.location.assign(url),
    onError: (e: Error) => toast.error(e.message),
  });

  async function handleTestar(entidadeId: string) {
    setTestando(entidadeId);
    try {
      const r = await listarNotas(entidadeId, format(subDays(new Date(), 30), "yyyy-MM-dd"), hoje());
      setTestes((t) => ({ ...t, [entidadeId]: { notas: r.notas.length, em: new Date() } }));
    } catch (e) {
      setTestes((t) => ({ ...t, [entidadeId]: { erro: (e as Error).message, em: new Date() } }));
    } finally {
      setTestando(null);
      queryClient.invalidateQueries({ queryKey: ["bling-situacao"] });
    }
  }

  const cfg = config.data;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-24 shrink-0 items-center justify-center rounded-md border bg-white px-3">
            <img src="/client/logo-bling.svg" alt="Bling" className="h-6 w-auto" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold leading-tight">Bling</h2>
            <p className="max-w-prose text-sm text-muted-foreground">
              As notas fiscais emitidas no Bling entram sozinhas no portal: a de entrada vira compra e a de saída vira
              venda. O portal só lê: não emite, não altera e não exclui nada no Bling.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 self-start rounded-md border px-2.5 py-1 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" aria-hidden />
          Somente leitura de NF-e
        </div>
      </header>

      {cfg && !cfg.origemPermitida && (
        <div role="alert" className="flex gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            Este endereço (<span className="font-medium">{window.location.origin}</span>) não está em{" "}
            <code className="rounded bg-amber-100 px-1">APP_ORIGENS</code> nos secrets do Supabase. A autorização até
            abre, mas a volta do Bling para cá seria recusada.
          </p>
        </div>
      )}

      <div className="overflow-hidden rounded-md border">
        {situacao.isLoading && (
          <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Carregando conexões…
          </div>
        )}
        {situacao.isError && <p className="px-4 py-6 text-sm text-destructive">{(situacao.error as Error).message}</p>}
        {situacao.isSuccess && linhas.length === 0 && (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            {selecionada?.tipo === "pf"
              ? "Sócio pessoa física não tem conta no Bling: a integração fica na empresa. Escolha a empresa no seletor do topo."
              : `${selecionada?.nome ?? "Esta empresa"} ainda não tem aplicativo Bling configurado.`}
          </p>
        )}

        <ul className="divide-y">
          {linhas.map((s) => {
            const id = s.entidade_id!;
            const entidade = entidades.find((e) => e.id === id);
            const appOk = cfg?.apps[id];
            const estado: Estado =
              appOk === false ? "sem_app" : s.conectado ? "conectado" : s.ultimo_erro ? "reautorizar" : "desconectado";
            const teste = testes[id];
            const podeConectar = !!cfg?.admin && appOk === true;

            return (
              <li key={id} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-center md:gap-6">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{entidade ? rotuloEntidadeCompleto(entidade) : "Empresa"}</span>
                    <Badge variant="outline" className={cn("font-medium", estados[estado].cls)}>{estados[estado].label}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">{descricao(estado, s)}</p>
                  {teste && (
                    <p className={cn("text-sm", "erro" in teste ? "text-rose-700" : "text-emerald-800")} aria-live="polite">
                      {"erro" in teste
                        ? teste.erro
                        : `Conexão testada: ${teste.notas} ${teste.notas === 1 ? "nota" : "notas"} de entrada nos últimos 30 dias.`}
                    </p>
                  )}
                  {estado === "conectado" && <div className="pt-2"><ImportacaoAutomatica entidadeId={id} /></div>}
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {estado === "conectado" && (
                    <Button variant="outline" size="sm" disabled={testando === id} onClick={() => handleTestar(id)}>
                      {testando === id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
                      Testar conexão
                    </Button>
                  )}
                  {estado !== "sem_app" && (
                    <Button
                      variant={estado === "conectado" ? "outline" : "default"}
                      size="sm"
                      disabled={!podeConectar || conectar.isPending}
                      title={cfg && !cfg.admin ? "Só administrador conecta o Bling." : undefined}
                      onClick={() => conectar.mutate(id)}
                    >
                      {conectar.isPending && conectar.variables === id ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <ExternalLink className="size-4" aria-hidden />
                      )}
                      {estado === "conectado" ? "Reconectar" : "Conectar ao Bling"}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="text-xs text-muted-foreground">
        O acesso fica guardado no servidor e se renova sozinho. Se passar 30 dias sem nenhum uso, o Bling exige nova
        autorização. Cada empresa conecta a própria conta Bling.
      </p>
    </div>
  );
}

function descricao(estado: Estado, s: { conectado_em: string | null; refresh_expira_em: string | null; ultimo_erro: string | null }) {
  switch (estado) {
    case "sem_app":
      return "O aplicativo desta empresa ainda não foi criado no Bling, ou o Client ID e o Secret dele não estão nos secrets do Supabase.";
    case "desconectado":
      return "Aplicativo pronto. Falta um administrador autorizar o acesso no Bling.";
    case "reautorizar":
      return s.ultimo_erro ?? "O acesso venceu. Um administrador precisa autorizar de novo.";
    case "conectado":
      return `Autorizado em ${fmtData(s.conectado_em)}. Renova sozinho; se ficar sem uso até ${fmtData(s.refresh_expira_em)}, pede nova autorização.`;
  }
}
