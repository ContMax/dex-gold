import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { supabase, type Tables } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, num } from "@/lib/format";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";

function Kpi({ titulo, valor, sub, destaque }: { titulo: string; valor: string; sub?: string; destaque?: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{titulo}</CardDescription>
        <CardTitle className={destaque ? "text-2xl text-amber-700" : "text-2xl"}>{valor}</CardTitle>
      </CardHeader>
      {sub && <CardContent className="text-xs text-muted-foreground">{sub}</CardContent>}
    </Card>
  );
}

export default function Painel() {
  const { entidadeId } = useEntidade();
  const { userId } = useAuth();
  const [alerta, setAlerta] = useState<Tables<"alerta"> | null>(null);
  const [tratativa, setTratativa] = useState("");

  const painel = useQuery({
    queryKey: ["painel", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_painel_financeiro").select("*").eq("entidade_id", entidadeId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const projecao = useQuery({
    queryKey: ["projecao", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_projecao_caixa", { p_entidade: entidadeId, p_dias: 90 });
      if (error) throw error;
      return data;
    },
  });

  const capital = useQuery({
    queryKey: ["capital", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_capital_empatado").select("*").eq("entidade_id", entidadeId).maybeSingle();
      if (error) throw error;
      return data; // null quando não há compra em aberto — a view não devolve zero
    },
  });

  const alertas = useQuery({
    queryKey: ["alertas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alerta")
        .select("*")
        .is("tratado_em", null)
        .order("severidade", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
  });

  const tratar = useMutation({
    mutationFn: async () => {
      if (!alerta) return;
      const { error } = await supabase
        .from("alerta")
        .update({ tratativa, tratado_em: new Date().toISOString(), tratado_por: userId })
        .eq("id", alerta.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Alerta tratado.");
      setAlerta(null);
      setTratativa("");
      invalidarFinanceiro();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const p = painel.data;
  const c = capital.data;
  const serie = (projecao.data ?? []).map((d) => ({ dia: fmtData(d.data).slice(0, 5), saldo: d.saldo_projetado }));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Painel — {p?.entidade_nome ?? "…"}</h1>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi titulo="Saldo de hoje" valor={brl(p?.saldo_hoje)} sub="saldo inicial + baixas, todas as contas" />
        <Kpi titulo="A pagar em aberto" valor={brl(p?.a_pagar_aberto)} sub={`vence em 7 dias: ${brl(p?.a_pagar_7_dias)}`} />
        <Kpi titulo="A receber em aberto" valor={brl(p?.a_receber_aberto)} />
        <Kpi titulo="Vencidos" valor={`${brl(p?.a_pagar_vencido)} / ${brl(p?.a_receber_vencido)}`} sub="a pagar / a receber" destaque={(p?.a_pagar_vencido ?? 0) > 0} />
        <Kpi titulo="Extrato a conciliar" valor={num(p?.extrato_a_conciliar, 0)} sub="linhas sem baixa correspondente" />
        <Kpi titulo="Alertas de bloqueio" valor={num(p?.alertas_bloqueio, 0)} destaque={(p?.alertas_bloqueio ?? 0) > 0} />
        <Kpi titulo="Alertas de aviso" valor={num(p?.alertas_aviso, 0)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Ciclo de caixa — capital na rua</CardTitle>
          <CardDescription>Compras já pagas em PIX cujo dinheiro ainda não voltou da refinaria.</CardDescription>
        </CardHeader>
        <CardContent>
          {c ? (
            <div className="grid grid-cols-2 gap-6 md:grid-cols-5">
              <div><div className="text-xs text-muted-foreground">Capital na rua</div><div className="text-2xl font-semibold">{brl(c.capital_na_rua)}</div></div>
              <div><div className="text-xs text-muted-foreground">Compras em aberto</div><div className="text-2xl font-semibold">{num(c.compras_em_aberto, 0)}</div></div>
              <div><div className="text-xs text-muted-foreground">Dias médios no giro</div><div className="text-2xl font-semibold">{num(c.dias_medios, 0)}</div></div>
              <div><div className="text-xs text-muted-foreground">Dias máximo</div><div className="text-2xl font-semibold">{num(c.dias_maximo, 0)}</div></div>
              <div><div className="text-xs text-muted-foreground">Acima de 60 dias</div><div className="text-2xl font-semibold">{brl(c.acima_60_dias ?? 0)}</div></div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhuma compra com dinheiro na rua.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Saldo projetado — próximos 90 dias</CardTitle>
          <CardDescription>Saldo de hoje mais os títulos em aberto pelo vencimento. Só o que ainda não foi pago ou recebido.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={serie} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e5e7eb" />
                <XAxis dataKey="dia" tickLine={false} axisLine={false} interval={13} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} width={90} fontSize={12} tickFormatter={(v: number) => brl(v).replace(/,\d\d$/, "")} />
                <Tooltip formatter={(v) => brl(Number(v))} labelFormatter={(l) => `Dia ${l}`} />
                <Line type="monotone" dataKey="saldo" name="Saldo projetado" stroke="#1d4ed8" strokeWidth={2} dot={false} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Alertas abertos</CardTitle>
          <CardDescription>Nascem por trigger e não se apagam. Tratar exige escrever a tratativa.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {(alertas.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">Nenhum alerta aberto.</p>}
          {(alertas.data ?? []).map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-md border p-3 text-sm">
              <SituacaoBadge situacao={a.severidade} />
              <span className="font-mono text-xs text-muted-foreground">{a.regra}</span>
              <span className="flex-1">{a.mensagem}</span>
              <span className="text-xs text-muted-foreground">{fmtData(a.created_at)}</span>
              <Button size="sm" variant="outline" onClick={() => setAlerta(a)}>Tratar</Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={!!alerta} onOpenChange={(o) => !o && setAlerta(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tratar alerta</DialogTitle></DialogHeader>
          <p className="text-sm">{alerta?.mensagem}</p>
          <Textarea placeholder="O que foi verificado e por quê o alerta pode ser encerrado" value={tratativa} onChange={(e) => setTratativa(e.target.value)} />
          <DialogFooter>
            <Button disabled={!tratativa.trim() || tratar.isPending} onClick={() => tratar.mutate()}>Registrar tratativa</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
