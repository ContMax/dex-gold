import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";

// Status do título da venda, à mão na aba Vendas. O status nunca é gravado: ele sai
// das baixas (vw_lancamento). "Alterar" é, portanto, lançar ou estornar baixa:
//   · Em aberto / Vencido / Parcial → "Marcar como recebido" lança uma baixa do saldo;
//   · Quitado / Parcial → "Voltar para em aberto" estorna as baixas.
// Cancelado não se muda aqui: vem do cancelamento da venda (botão Cancelar).

export type VendaStatus = {
  id: string;
  numero: number | null;
  entidade_id: string;
  lancamento_id: string;
  titulo_situacao: string;
  titulo_saldo: number | null;
  total: number | null;
};

const hoje = () => format(new Date(), "yyyy-MM-dd");
const OBS = "Marcado como recebido em Vendas";

export function StatusTituloDialog({ venda, onClose }: { venda: VendaStatus; onClose: () => void }) {
  const { userId } = useAuth();
  const contas = useContas(venda.entidade_id);
  const [contaId, setContaId] = useState("");
  const [data, setData] = useState(hoje());
  const [valor, setValor] = useState(String(venda.titulo_saldo ?? venda.total ?? 0));

  const conta = contaId || contas.data?.[0]?.id || "";
  const sit = venda.titulo_situacao;
  const podeReceber = sit !== "quitado" && sit !== "cancelado";
  const podeReabrir = sit === "quitado" || sit === "parcial" || sit === "parcial_vencido";

  const baixas = useQuery({
    queryKey: ["venda-baixas", venda.lancamento_id],
    gcTime: 0,
    enabled: podeReabrir,
    queryFn: async () => {
      const { data, error } = await supabase.from("baixa")
        .select("id, data, valor, conciliacao(id)")
        .eq("lancamento_id", venda.lancamento_id)
        .order("data").order("id");
      if (error) throw error;
      return data;
    },
  });
  const conciliadas = (baixas.data ?? []).filter((b) => (b.conciliacao as unknown[] | null)?.length);

  const receber = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("baixa").insert({
        lancamento_id: venda.lancamento_id,
        conta_id: conta,
        data,
        valor: Number(valor),
        observacao: OBS,
        criado_por: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(`Venda nº ${venda.numero} marcada como recebida.`); invalidarFinanceiro(); onClose(); },
    // A mensagem do trigger já vem em português.
    onError: (e: Error) => toast.error(e.message),
  });

  const reabrir = useMutation({
    mutationFn: async () => {
      const { data: apagadas, error } = await supabase.from("baixa").delete()
        .eq("lancamento_id", venda.lancamento_id).select("id");
      if (error) throw error;
      // Delete barrado pelo RLS não dá erro: volta sem linha.
      if (!apagadas.length) throw new Error("Nada foi estornado: seu login não pode desfazer baixas.");
    },
    onSuccess: () => { toast.success(`Venda nº ${venda.numero} voltou para em aberto.`); invalidarFinanceiro(); onClose(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const valorNum = Number(valor);
  const saldo = venda.titulo_saldo ?? 0;
  const valorOk = Number.isFinite(valorNum) && valorNum > 0 && valorNum <= saldo + 0.005;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (podeReceber && conta && valorOk && data && !receber.isPending) receber.mutate();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Status da venda nº {venda.numero}</DialogTitle>
          <DialogDescription>
            Hoje: <SituacaoBadge situacao={sit} /> · total {brl(venda.total)} · saldo {brl(saldo)}. O status vem dos recebimentos lançados:
            marcar como recebido lança o recebimento; voltar para em aberto o estorna.
          </DialogDescription>
        </DialogHeader>

        {sit === "cancelado" && (
          <p className="text-sm text-muted-foreground">O título está cancelado porque a venda foi cancelada. Isso não se desfaz por aqui.</p>
        )}

        {podeReceber && (
          <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-sm font-medium">Marcar como recebido</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <Label>Conta que recebeu</Label>
                <Select value={conta} onValueChange={setContaId}>
                  <SelectTrigger><SelectValue placeholder="Conta" /></SelectTrigger>
                  <SelectContent>{(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome} · {c.banco}</SelectItem>)}</SelectContent>
                </Select>
                {contas.data && contas.data.length === 0 && (
                  <p className="text-xs text-amber-700">Nenhuma conta bancária ativa nesta empresa. Cadastre em Cadastros › Contas bancárias.</p>
                )}
              </div>
              <div className="space-y-1"><Label>Data do recebimento</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
              <div className="space-y-1">
                <Label>Valor</Label>
                <Input inputMode="decimal" className="text-right tabular-nums" value={valor} aria-invalid={!valorOk}
                  onChange={(e) => setValor(e.target.value.replace(",", "."))} />
              </div>
            </div>
            {!valorOk && <p role="alert" className="text-sm text-destructive">O valor vai de R$ 0,01 até o saldo ({brl(saldo)}).</p>}
            <Button type="submit" disabled={!conta || !valorOk || !data || receber.isPending}>Marcar como recebido</Button>
          </form>
        )}

        {podeReabrir && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm font-medium">Voltar para em aberto</p>
            {baixas.isSuccess && (
              <ul className="text-xs text-muted-foreground">
                {baixas.data.map((b) => <li key={b.id}>{fmtData(b.data)} · {brl(b.valor)}{(b.conciliacao as unknown[] | null)?.length ? " · conciliado com o extrato" : ""}</li>)}
              </ul>
            )}
            {conciliadas.length > 0 && (
              <p role="alert" className="text-sm text-destructive">
                Há recebimento conciliado com o extrato. Desfaça a conciliação antes de estornar.
              </p>
            )}
            <Button variant="outline" disabled={!baixas.isSuccess || conciliadas.length > 0 || reabrir.isPending} onClick={() => reabrir.mutate()}>
              Estornar recebimentos
            </Button>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
