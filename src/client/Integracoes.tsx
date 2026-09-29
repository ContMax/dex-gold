import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { format, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { queryClient } from "@/lib/queryClient";
import { data as fmtData, hoje } from "@/lib/format";
import { rotuloEntidadeCompleto } from "@/lib/entidade";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listarNotas, urlDeAutorizacao } from "@/client/bling";

// Uma conta Bling por empresa (9031). A tela só mostra a situação — o token nunca
// sai do banco — e manda o admin ao Bling para autorizar.
export default function Integracoes() {
  const { entidades } = useEntidade();
  const [params, setParams] = useSearchParams();
  const [testando, setTestando] = useState<string | null>(null);

  const situacao = useQuery({
    queryKey: ["bling-situacao"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_bling_situacao");
      if (error) throw error;
      return data;
    },
  });

  // O Bling devolve o navegador para cá com ?bling=conectado|recusado|erro.
  useEffect(() => {
    const r = params.get("bling");
    if (!r) return;
    const nome = entidades.find((e) => e.id === params.get("entidade"))?.nome ?? "a empresa";
    if (r === "conectado") toast.success(`Bling conectado para ${nome}.`);
    else toast.error(`Bling não conectado para ${nome}: ${params.get("motivo") ?? "sem motivo informado."}`);
    queryClient.invalidateQueries({ queryKey: ["bling-situacao"] });
    setParams({}, { replace: true });
  }, [params, setParams, entidades]);

  const conectar = useMutation({
    mutationFn: urlDeAutorizacao,
    onSuccess: (url) => window.location.assign(url),
    onError: (e: Error) => toast.error(e.message),
  });

  async function handleTestar(entidadeId: string) {
    setTestando(entidadeId);
    try {
      const de = format(subDays(new Date(), 30), "yyyy-MM-dd");
      const r = await listarNotas(entidadeId, de, hoje());
      toast.success(`Conexão funcionando: ${r.notas.length} nota(s) de entrada nos últimos 30 dias.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTestando(null);
      queryClient.invalidateQueries({ queryKey: ["bling-situacao"] });
    }
  }

  const linhas = situacao.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="titulo-pagina">Integrações</h1>
        <p className="text-sm text-muted-foreground">
          Bling: leitura das notas fiscais de cada empresa. Só administrador conecta; o acesso é só de leitura.
        </p>
      </div>

      {situacao.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {situacao.isError && <p className="text-sm text-destructive">{(situacao.error as Error).message}</p>}
      {situacao.isSuccess && linhas.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhuma empresa com aplicativo Bling configurado.</p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {linhas.map((s) => {
          const entidade = entidades.find((e) => e.id === s.entidade_id);
          return (
            <Card key={s.entidade_id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{entidade ? rotuloEntidadeCompleto(entidade) : "Empresa"}</CardTitle>
                  {s.conectado ? <Badge variant="secondary">conectado</Badge> : <Badge variant="outline">não conectado</Badge>}
                </div>
                <CardDescription>
                  {s.conectado
                    ? `Autorizado em ${fmtData(s.conectado_em)}. Se ficar sem uso até ${fmtData(s.refresh_expira_em)}, será preciso autorizar de novo.`
                    : s.ultimo_erro ?? "Ainda não autorizado no Bling."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button
                  variant={s.conectado ? "outline" : "default"}
                  disabled={conectar.isPending}
                  onClick={() => conectar.mutate(s.entidade_id!)}
                >
                  {s.conectado ? "Reconectar" : "Conectar Bling"}
                </Button>
                {s.conectado && (
                  <Button variant="outline" disabled={testando === s.entidade_id} onClick={() => handleTestar(s.entidade_id!)}>
                    {testando === s.entidade_id ? "Testando…" : "Testar conexão"}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
