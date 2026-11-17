import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { contaConfere, lerOfx, type OfxDescartada } from "@/lib/ofx";
import { invalidarFinanceiro } from "@/lib/queryClient";

// Importa um OFX (extrato do banco ou fatura do cartão) para a conta escolhida.
// Era a importação da Conciliação; desde 17/11/2026 também a da pessoa física,
// em Pagar / Receber → A classificar. Mesmo arquivo de novo não duplica: a
// importação é reaproveitada pelo hash e as linhas, pelo índice (conta_id, fitid).

type Conta = { id: string; nome: string; numero: string | null };

const resumoDescartadas = (linhas: OfxDescartada[]) =>
  linhas.slice(0, 5).map((d) => `${d.data ?? "sem data"} ${d.valor ?? "sem valor"}, ${d.motivo}`).join("; ") + (linhas.length > 5 ? "; …" : "");

export function useImportarExtrato(conta: Conta | undefined, userId: string | null) {
  return useMutation({
    mutationFn: async (arquivo: File) => {
      if (!conta) throw new Error("Escolha a conta antes de importar.");
      const ofx = await lerOfx(arquivo);
      // Arquivo de outra conta não entra: recusa antes de gravar qualquer linha.
      if (!contaConfere(conta.numero, ofx.conta)) {
        const banco = ofx.conta.banco ? ` (banco ${ofx.conta.banco})` : "";
        throw new Error(`Este arquivo é da conta ${ofx.conta.numero}${banco}; a conta escolhida é ${conta.nome}. Escolha a conta certa no seletor e importe de novo.`);
      }
      if (ofx.transacoes.length === 0) {
        throw new Error(ofx.descartadas.length
          ? `Nenhuma transação legível: ${ofx.descartadas.length} linha(s) ignorada(s) (${resumoDescartadas(ofx.descartadas)}).`
          : "Nenhuma transação encontrada no arquivo.");
      }

      // Mesmo arquivo de novo: reaproveita a importação em vez de duplicar.
      let importacaoId: string;
      const existente = await supabase.from("importacao_extrato").select("id").eq("conta_id", conta.id).eq("hash_sha256", ofx.hash).maybeSingle();
      if (existente.error) throw existente.error;
      if (existente.data) {
        importacaoId = existente.data.id;
      } else {
        const { data, error } = await supabase.from("importacao_extrato").insert({
          conta_id: conta.id, arquivo_nome: arquivo.name, hash_sha256: ofx.hash,
          periodo_ini: ofx.periodoIni, periodo_fim: ofx.periodoFim, linhas: ofx.transacoes.length, importado_por: userId,
        }).select("id").single();
        if (error) throw error;
        importacaoId = data.id;
      }

      // O índice único (conta_id, fitid) é o que permite reimportar sem duplicar.
      const { data: novas, error } = await supabase
        .from("extrato_item")
        .upsert(
          ofx.transacoes.map((t) => ({ conta_id: conta.id, importacao_id: importacaoId, fitid: t.fitid, data: t.data, valor: t.valor, descricao: t.descricao, memo: t.memo })),
          { onConflict: "conta_id,fitid", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw error;
      const contagem = await supabase.from("importacao_extrato").update({ linhas_novas: novas.length }).eq("id", importacaoId);
      if (contagem.error) throw contagem.error;
      return { total: ofx.transacoes.length, novas: novas.length, descartadas: ofx.descartadas };
    },
    onSuccess: ({ total, novas, descartadas }) => {
      if (descartadas.length) {
        // Não pode passar batido: a linha ignorada não entrou no extrato.
        toast.warning(`${total} linha(s) lida(s), ${novas} nova(s). ${descartadas.length} linha(s) do arquivo ignorada(s): ${resumoDescartadas(descartadas)}.`, { duration: 15000 });
      } else {
        toast.success(`${total} linha(s) no arquivo, ${novas} nova(s).`);
      }
      invalidarFinanceiro();
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
