// Remessa (9065; fluxo novo em 14/11/2026, 9072; comprador e metal em 19/11/2026, 9078).
//
// Organizar: selecionar as compras → escolher para quem vai (cliente com
// "Compra nosso ouro") e o que vai (ouro, prata/outros ou tudo) → validar
// (cada parte da compra vai em uma remessa só; o que falta de arquivo é só
// aviso) → confirmar a remessa (fn_registrar_remessa grava, numera por
// comprador e marca as compras como vendidas a ele) → baixar o ZIP e o
// relatório. O ZIP vem depois de registrar: se falhar, a remessa fica e se
// baixa de novo pelo histórico.
//
// Situação: remessa nova nasce "montada". No histórico, admin/operador troca à
// mão entre Montada, Enviada (com a data) e Parada (04/12/2026, 9081). Só o
// rótulo muda: não mexe no "Enviado" das compras.
//
// Excluir (03/12/2026, 9080): no histórico, para admin/operador. As compras da
// remessa que não estão em outra voltam para "Não enviado". Enquanto a compra
// está numa remessa, o "Vendido para" não deixa voltar para "Não".

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeft, Ban, CheckCircle2, ChevronDown, ClipboardCopy, ChevronRight, Download, FileDown, History, Loader2, PackageCheck, PackagePlus, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { queryClient } from "@/lib/queryClient";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CNPJ_AURORA, rotuloComprador, useCompradores } from "@/client/aurora/CompradorDialog";
import { ColarNaAurora } from "@/client/aurora/ColarNaAurora";
import { linhasAurora } from "@/client/aurora/linhas";
import { nomeDeArquivo } from "@/client/pdf";
import { buscarPendencias, invalidarRemessa, type Pendencia } from "./useRemessa";
import { baixarRemessaZip } from "./remessaZip";
import { buscarAdicionais, gramasDosAdicionais, ListaAdicionais, NovoAdicional, type Adicional } from "./adicional";
import { AbaAvulsas } from "./RemessaAvulsa";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** O que vai na remessa (9078). */
export type Metal = "ouro" | "outros" | "tudo";
const METAIS: Record<Metal, string> = {
  ouro: "Ouro (só os gramas de ouro)",
  outros: "Prata e outros metais",
  tudo: "Tudo (ouro + prata e outros)",
};
export const METAL_CURTO: Record<Metal, string> = { ouro: "Ouro", outros: "Prata/outros", tudo: "Ouro + prata/outros" };
type Parte = "ouro" | "outros";
const partesDo = (m: Metal): Parte[] => (m === "tudo" ? ["ouro", "outros"] : [m]);

type Remessa = {
  id: string;
  numero: number;
  criada_em: string;
  criada_por: string | null;
  compras: string[];
  incompletas: number;
  situacao: string;
  enviada_em: string | null;
  observacao: string | null;
  /** Nulo quando o comprador foi digitado ("Outra empresa", 9079). */
  comprador_id: string | null;
  comprador: string;
  comprador_documento: string | null;
  metal: Metal;
};
/** bruto = gramas brutas de OURO (vw_compra.peso_ouro_g); fora = prata e outros metais. */
type Gramas = { bruto: number; puro: number; fora: number };

/** "Aurora" ou o nome da empresa compradora. */
const nomeComprador = (r: { comprador: string; comprador_documento: string | null }) =>
  r.comprador_documento === CNPJ_AURORA ? "Aurora" : r.comprador;

// Gramas e valor pago de cada compra (vw_compra), em lotes para a URL do .in() não estourar.
async function gramasDasCompras(ids: string[]) {
  const mapa = new Map<string, Gramas & { valor: number; cancelada: boolean }>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from("vw_compra")
      .select("id, peso_ouro_g, peso_outros_g, gramas_finas_declaradas, valor_pago, situacao")
      .in("id", ids.slice(i, i + 150));
    if (error) throw error;
    for (const c of data) {
      mapa.set(c.id!, {
        bruto: c.peso_ouro_g ?? 0,
        fora: c.peso_outros_g ?? 0,
        puro: c.gramas_finas_declaradas ?? 0,
        valor: c.valor_pago ?? 0,
        cancelada: c.situacao === "cancelada",
      });
    }
  }
  return mapa;
}

/** Texto do peso conforme o metal da remessa. Sem teor informado, o puro é "—", não zero.
 *  Ouro: prata e outros metais não somam e aparecem à parte (16/11/2026). */
const textoGramas = ({ bruto, puro, fora }: Gramas, metal: Metal = "ouro") => {
  const ouro = `${num(bruto, 1)} g ouro bruto · ${puro > 0 || bruto === 0 ? `${num(puro, 2)} g` : "—"} ouro puro`;
  if (metal === "outros") return `${num(fora, 1)} g de prata/outros`;
  if (metal === "tudo") return `${ouro} · ${num(fora, 1)} g de prata/outros`;
  return ouro + (fora > 0 ? ` (fora: ${num(fora, 1)} g de prata/outros)` : "");
};

/** "Montada", "Enviada em 16/07/2026" ou "Parada". */
export const textoSituacao = (r: { situacao: string; enviada_em: string | null }) =>
  r.situacao === "enviada" ? `Enviada${r.enviada_em ? ` em ${fmtData(r.enviada_em)}` : ""}` : r.situacao === "parada" ? "Parada" : "Montada";

function SeloSituacao({ remessa }: { remessa: Pick<Remessa, "situacao" | "enviada_em"> }) {
  const classe =
    remessa.situacao === "enviada"
      ? "border-[#2F5D6A]/40 bg-[#2F5D6A]/10 text-[#2F5D6A] dark:text-[#9cc7d3]"
      : remessa.situacao === "parada"
        ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
        : "border-border bg-muted text-muted-foreground";
  return (
    <span className={cn("whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium", classe)}>
      {textoSituacao(remessa).replace(/\/\d{4}$/, "")}
    </span>
  );
}

/** Quem montou; as levas antigas vieram das pastas. */
const origemRemessa = (r: Remessa) =>
  r.criada_por ? ` · ${r.criada_por}` : r.observacao?.includes("Importada das pastas") ? " · importada das pastas" : "";

// ---------------------------------------------------------------------
// Organizar remessa
// ---------------------------------------------------------------------

type Passo = "quem" | "validar" | "confirmar" | "pronta";

const OUTRA = "__outra__";
/** Como o banco grava o nome digitado: sem espaço sobrando (fn_registrar_remessa, 9079). */
const normalizarNome = (n: string) => n.trim().replace(/\s+/g, " ");

/** Nomes já digitados (nas compras e nas remessas), como sugestão para "Outra empresa". */
function useNomesDigitados(ativo: boolean) {
  return useQuery({
    queryKey: ["compradores_digitados", "remessa"],
    enabled: ativo,
    queryFn: async () => {
      const [compras, remessas] = await Promise.all([
        supabase.from("compra").select("comprador_nome").not("comprador_nome", "is", null).limit(500),
        supabase.from("remessa").select("comprador_nome").not("comprador_nome", "is", null).limit(500),
      ]);
      if (compras.error) throw compras.error;
      if (remessas.error) throw remessas.error;
      return [...new Set([...compras.data, ...remessas.data].map((d) => d.comprador_nome!))].sort();
    },
  });
}

/** A compra tem a parte? Sem itens, o peso conta como ouro (como no banco, fn_compra_tem_parte). */
const temParte = (g: Gramas | undefined, parte: Parte) =>
  parte === "outros" ? (g?.fora ?? 0) > 0 : (g?.bruto ?? 0) > 0 || (g?.fora ?? 0) === 0;
const remessaDaParte = (p: Pendencia, parte: Parte) => (parte === "ouro" ? p.remessa_ouro : p.remessa_outros);

function ListaCompras({ lista, fim }: { lista: Pendencia[]; fim: (p: Pendencia) => ReactNode }) {
  return (
    <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
      {lista.map((p) => (
        <li key={p.compra_id} className="tabular-nums">
          {fmtData(p.data)} · {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}: <b>{fim(p)}</b>
        </li>
      ))}
    </ul>
  );
}

/** Compras que ficam de fora, com o motivo de cada uma. */
function Bloqueio({ lista, um, varios, fim }: { lista: Pendencia[]; um: string; varios: string; fim: (p: Pendencia) => ReactNode }) {
  if (lista.length === 0) return null;
  return (
    <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
      <p className="flex items-center gap-2 font-medium text-destructive">
        <Ban className="size-4" aria-hidden />
        {lista.length === 1 ? `1 ${um}` : `${lista.length} ${varios}`}
      </p>
      <ListaCompras lista={lista} fim={fim} />
    </div>
  );
}

export function OrganizarRemessa({ entidadeId, compras, empresa, logoEmpresa, disabled, onFim }: {
  entidadeId: string;
  /** Ids das compras confirmadas e selecionadas na lista. */
  compras: string[];
  empresa: string;
  logoEmpresa: string;
  disabled?: boolean;
  onFim?: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [passo, setPasso] = useState<Passo>("quem");
  const [confirmando, setConfirmando] = useState(false);
  const [criada, setCriada] = useState<Remessa | null>(null);
  const [compradorId, setCompradorId] = useState("");
  const [metal, setMetal] = useState<Metal>("ouro");
  // Ouro adicional sem NF (9085), gravado junto com a remessa.
  const [adicionais, setAdicionais] = useState<Adicional[]>([]);
  // Trocar o metal tira o adicional que não cabe mais.
  const trocarMetal = (m: Metal) => {
    setMetal(m);
    setAdicionais((l) => l.filter((a) => (m === "ouro" ? a.ouro : m === "outros" ? !a.ouro : true)));
  };

  // "Outra empresa" (9079): nome digitado, que fica só na remessa e na compra.
  const [outraNome, setOutraNome] = useState("");
  const outra = compradorId === OUTRA;
  const nomeOutra = normalizarNome(outraNome);

  const compradores = useCompradores();
  const sugestoes = useNomesDigitados(aberto);
  const comprador = compradores.data?.find((c) => c.id === compradorId);
  // A Aurora vem escolhida; sem ela, a primeira da lista.
  useEffect(() => {
    if (compradorId || !compradores.data) return;
    setCompradorId((compradores.data.find((c) => c.documento === CNPJ_AURORA) ?? compradores.data[0])?.id ?? OUTRA);
  }, [compradores.data, compradorId]);
  const paraQuem = outra ? nomeOutra : comprador ? nomeComprador({ comprador: comprador.nome, comprador_documento: comprador.documento }) : "";
  const compradorOk = outra ? nomeOutra !== "" : !!comprador;
  /** A compra já foi vendida (sem remessa) a quem está escolhido? */
  const mesmoComprador = (p: Pendencia) =>
    outra ? p.comprador_id == null && normalizarNome(p.comprador_nome ?? "").toLowerCase() === nomeOutra.toLowerCase() : p.comprador_id === compradorId;

  const validacao = useQuery({
    queryKey: ["remessa_pendencias", entidadeId, "ids", compras],
    enabled: aberto && compras.length > 0,
    queryFn: async () => {
      const pendencias = await buscarPendencias(entidadeId, { compras });
      const gramas = await gramasDasCompras(pendencias.map((p) => p.compra_id));
      return { pendencias, gramas };
    },
  });
  const pendencias = validacao.data?.pendencias ?? [];
  const gramasDe = (id: string) => validacao.data?.gramas.get(id);
  const partes = partesDo(metal);

  // Cada compra, para o comprador e o metal escolhidos.
  const semParte: Pendencia[] = [];
  const vendidaOutra: Pendencia[] = [];
  const jaEmRemessa: Pendencia[] = [];
  const livres: { p: Pendencia; partes: Parte[] }[] = [];
  for (const p of pendencias) {
    const g = gramasDe(p.compra_id);
    const tem = partes.filter((pt) => temParte(g, pt));
    const soltas = tem.filter((pt) => remessaDaParte(p, pt) == null);
    if (tem.length === 0) semParte.push(p);
    else if (soltas.length === 0) jaEmRemessa.push(p);
    // Vendida a outra empresa sem remessa ("Vendido para", 9077).
    else if (p.enviado && !mesmoComprador(p) && p.ultima_remessa == null) vendidaOutra.push(p);
    else livres.push({ p, partes: soltas });
  }
  const gramasLivre = ({ p, partes: pts }: { p: Pendencia; partes: Parte[] }): Gramas => {
    const g = gramasDe(p.compra_id) ?? { bruto: 0, puro: 0, fora: 0 };
    return {
      bruto: pts.includes("ouro") ? g.bruto : 0,
      puro: pts.includes("ouro") ? g.puro : 0,
      // Na remessa de ouro, a prata aparece como "fora".
      fora: pts.includes("outros") || metal === "ouro" ? g.fora : 0,
    };
  };
  // Mista: a outra parte fica (a prata numa remessa de ouro, e vice-versa).
  const mistas = metal === "tudo" ? [] : livres.filter(({ p }) => {
    const g = gramasDe(p.compra_id);
    return (g?.bruto ?? 0) > 0 && (g?.fora ?? 0) > 0;
  });
  const incompletas = livres.filter(({ p }) => p.faltando.length > 0);
  const totalCompras = livres.reduce<Gramas>((t, l) => {
    const g = gramasLivre(l);
    return { bruto: t.bruto + g.bruto, puro: t.puro + g.puro, fora: t.fora + g.fora };
  }, { bruto: 0, puro: 0, fora: 0 });
  const gAdicional = gramasDosAdicionais(adicionais);
  const total: Gramas = {
    bruto: totalCompras.bruto + gAdicional.bruto,
    puro: totalCompras.puro + gAdicional.puro,
    fora: totalCompras.fora + gAdicional.fora,
  };
  const oQueVai = plural(livres.length, "compra", "compras") + (adicionais.length ? ` + ${plural(adicionais.length, "adicional", "adicionais")}` : "");

  const abrir = () => {
    setPasso("quem");
    setCriada(null);
    setAdicionais([]);
    setAberto(true);
  };
  const fechar = () => {
    if (confirmando) return;
    setAberto(false);
    if (criada) onFim?.();
  };

  const handleConfirmar = async () => {
    if (!compradorOk) return;
    setConfirmando(true);
    try {
      const ids = livres.map(({ p }) => p.compra_id);
      const p_adicionais = adicionais.map((a) => ({ descricao: a.descricao, teor_id: a.teor_id, gramas: a.gramas }));
      const { data: numero, error } = await supabase.rpc("fn_registrar_remessa", outra
        ? { p_entidade: entidadeId, p_compras: ids, p_metal: metal, p_comprador_nome: nomeOutra, p_adicionais }
        : { p_entidade: entidadeId, p_compras: ids, p_metal: metal, p_comprador: comprador!.id, p_adicionais });
      if (error) throw error;
      // A recém-criada: a mais nova da empresa com esse número.
      const { data: r, error: erroR } = await supabase
        .from("remessa")
        .select("id, numero, criada_em, situacao, enviada_em, observacao, comprador_id, comprador_nome, metal")
        .eq("entidade_id", entidadeId)
        .eq("numero", numero)
        .order("criada_em", { ascending: false })
        .limit(1)
        .single();
      if (erroR) throw erroR;
      setCriada({
        ...r, metal: r.metal as Metal, criada_por: null, compras: ids, incompletas: incompletas.length,
        comprador: outra ? (r.comprador_nome ?? nomeOutra) : comprador!.nome,
        comprador_documento: outra ? null : comprador!.documento,
      });
      setPasso("pronta");
      toast.success(`Remessa nº ${numero} para ${paraQuem} montada com ${oQueVai}.`);
      invalidarRemessa();
      queryClient.invalidateQueries({ queryKey: ["compras"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setConfirmando(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={abrir} disabled={disabled || compras.length === 0}
        title={compras.length === 0 ? "Selecione as compras confirmadas que vão na remessa" : undefined}>
        <PackagePlus className="mr-2 h-4 w-4" />
        Organizar remessa
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {passo === "pronta" && criada
                ? `Remessa nº ${criada.numero} para ${nomeComprador(criada)} montada`
                : passo === "quem" || !paraQuem ? "Organizar remessa" : `Organizar remessa para ${paraQuem}`}
            </DialogTitle>
            <DialogDescription asChild>
              <div><Etapas passo={passo} /></div>
            </DialogDescription>
          </DialogHeader>

          {passo === "pronta" && criada ? (
            <div className="-mx-6 sm:mx-0">
              <DetalheRemessa remessa={criada} empresa={empresa} logoEmpresa={logoEmpresa} nova />
            </div>
          ) : passo === "quem" ? (
            <div className="space-y-4 text-sm">
              <div className="space-y-1.5">
                <Label htmlFor="remessa-comprador">Para qual empresa vai a remessa?</Label>
                {compradores.isLoading ? (
                  <p className="text-muted-foreground">Carregando…</p>
                ) : compradores.isError ? (
                  <p className="text-destructive">{(compradores.error as Error).message}</p>
                ) : (
                  <Select value={compradorId} onValueChange={setCompradorId}>
                    <SelectTrigger id="remessa-comprador"><SelectValue placeholder="Escolha a empresa" /></SelectTrigger>
                    <SelectContent>
                      {(compradores.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{rotuloComprador(c)}</SelectItem>)}
                      <SelectItem value={OUTRA}>Outra empresa</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                {outra && (
                  <>
                    <Input
                      autoFocus
                      list="remessa-compradores-digitados"
                      value={outraNome}
                      onChange={(e) => setOutraNome(e.target.value)}
                      placeholder="Nome da empresa"
                      aria-label="Nome da empresa"
                    />
                    <datalist id="remessa-compradores-digitados">
                      {(sugestoes.data ?? []).map((n) => <option key={n} value={n} />)}
                    </datalist>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  {outra
                    ? "O nome fica só na remessa e nas compras. Para a empresa aparecer na lista, cadastre-a (com CNPJ) em Cadastros → Clientes e marque \"Compra nosso ouro\"."
                    : "Empresa nova: cadastre-a (com CNPJ) em Cadastros → Clientes e marque \"Compra nosso ouro\", ou escolha \"Outra empresa\"."}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="remessa-metal">O que vai na remessa?</Label>
                <Select value={metal} onValueChange={(v) => trocarMetal(v as Metal)}>
                  <SelectTrigger id="remessa-metal"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(METAIS) as Metal[]).map((m) => <SelectItem key={m} value={m}>{METAIS[m]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : validacao.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Conferindo as compras…</p>
          ) : validacao.isError ? (
            <p className="text-sm text-destructive">{(validacao.error as Error).message}</p>
          ) : passo === "validar" ? (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                Para <b className="text-foreground">{paraQuem}</b> · {METAL_CURTO[metal]}
              </p>
              <Bloqueio lista={jaEmRemessa} um="compra já está em remessa e fica de fora" varios="compras já estão em remessa e ficam de fora"
                fim={(p) => `remessa nº ${partes.map((pt) => remessaDaParte(p, pt)).filter((n) => n != null).join(", ")}${p.remessa_comprador ? ` (${p.remessa_comprador})` : ""}`} />
              <Bloqueio lista={vendidaOutra} um="compra já foi vendida a outra empresa e fica de fora" varios="compras já foram vendidas a outra empresa e ficam de fora"
                fim={(p) => `vendida a ${p.comprador_nome ?? "outra empresa"}`} />
              <Bloqueio lista={semParte}
                um={metal === "outros" ? "compra não tem prata nem outros metais e fica de fora" : "compra não tem ouro e fica de fora"}
                varios={metal === "outros" ? "compras não têm prata nem outros metais e ficam de fora" : "compras não têm ouro e ficam de fora"}
                fim={(p) => metal === "outros" ? `${num(gramasDe(p.compra_id)?.bruto ?? 0, 1)} g de ouro` : `${num(gramasDe(p.compra_id)?.fora ?? 0, 1)} g de prata/outros`} />
              {mistas.length > 0 && (
                <div className="rounded-md border p-3 text-xs">
                  <p className="font-medium">{metal === "ouro" ? "Só o ouro vai. Ficam fora do peso:" : "Só a prata e os outros metais vão. O ouro fica:"}</p>
                  <ul className="mt-1 space-y-1">
                    {mistas.map(({ p }) => {
                      const g = gramasDe(p.compra_id);
                      return (
                        <li key={p.compra_id} className="tabular-nums">
                          {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}: {metal === "ouro"
                            ? `vai ${num(g?.bruto ?? 0, 1)} g de ouro; ${num(g?.fora ?? 0, 1)} g de prata/outros ficam`
                            : `vai ${num(g?.fora ?? 0, 1)} g de prata/outros; ${num(g?.bruto ?? 0, 1)} g de ouro ficam`}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {livres.length > 0 && (incompletas.length === 0 ? (
                <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-4" aria-hidden />
                  {livres.length === 1 ? "A compra está com os arquivos completos." : `As ${livres.length} compras estão com os arquivos completos.`}
                </p>
              ) : (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
                  <p className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="size-4" aria-hidden />
                    {plural(incompletas.length, "compra com arquivo faltando", "compras com arquivo faltando")} (dá para seguir)
                  </p>
                  <ListaCompras lista={incompletas.map(({ p }) => p)} fim={(p) => p.faltando.join(", ")} />
                </div>
              ))}
              {livres.length > 0 && (
                <div className="space-y-2 rounded-md border p-3">
                  <p className="font-medium">Ouro adicional (sem NF)</p>
                  <p className="text-xs text-muted-foreground">
                    Moedas, ouro puro, sobras: o que não é compra. O que foi comprado de CPF precisa de NF e entra como compra.
                  </p>
                  <ListaAdicionais lista={adicionais} onRemover={(_, i) => setAdicionais((l) => l.filter((__, j) => j !== i))} />
                  <NovoAdicional metal={metal} onAdicionar={(a) => setAdicionais((l) => [...l, a])} />
                </div>
              )}
              {livres.length > 0 ? (
                <p className="rounded-md border bg-muted/40 px-3 py-2 tabular-nums">
                  Vão na remessa: <b>{oQueVai}</b> · {textoGramas(total, metal)}
                </p>
              ) : (
                <p className="text-muted-foreground">Nenhuma das compras selecionadas pode entrar nesta remessa.</p>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-sm">
              <p>
                Confirmar a remessa para <b>{paraQuem}</b> com <b>{oQueVai}</b> ({textoGramas(total, metal)})?
              </p>
              {adicionais.length > 0 && (
                <div className="rounded-md border px-3 py-2 text-xs">
                  <p className="font-medium">Ouro adicional</p>
                  <ListaAdicionais lista={adicionais} />
                </div>
              )}
              <p className="text-muted-foreground">
                As compras ficam marcadas como vendidas a {paraQuem}, e o que vai nesta remessa não pode entrar em outra. Depois de confirmar, você baixa o ZIP e o relatório.
              </p>
              {incompletas.length > 0 && (
                <p className="text-amber-700 dark:text-amber-400">{plural(incompletas.length, "compra vai", "compras vão")} com arquivo faltando.</p>
              )}
            </div>
          )}

          <DialogFooter>
            {passo === "quem" && (
              <>
                <Button variant="outline" onClick={fechar}>Cancelar</Button>
                <Button onClick={() => setPasso("validar")} disabled={!compradorOk}>Continuar</Button>
              </>
            )}
            {passo === "validar" && (
              <>
                <Button variant="outline" onClick={() => setPasso("quem")}>
                  <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
                </Button>
                <Button onClick={() => setPasso("confirmar")} disabled={validacao.isLoading || validacao.isError || livres.length === 0}>
                  Continuar
                </Button>
              </>
            )}
            {passo === "confirmar" && (
              <>
                <Button variant="outline" onClick={() => setPasso("validar")} disabled={confirmando}>
                  <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
                </Button>
                <Button onClick={handleConfirmar} disabled={confirmando}>
                  {confirmando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PackageCheck className="mr-2 h-4 w-4" />}
                  Confirmar a remessa
                </Button>
              </>
            )}
            {passo === "pronta" && <Button variant="outline" onClick={fechar}>Fechar</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const ETAPAS: [Passo, string][] = [["quem", "Para quem"], ["validar", "Validar"], ["confirmar", "Confirmar"], ["pronta", "Baixar"]];

function Etapas({ passo }: { passo: Passo }) {
  const atual = ETAPAS.findIndex(([p]) => p === passo);
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-xs">
      {ETAPAS.map(([p, rotulo], i) => (
        <li key={p} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-muted-foreground/50" aria-hidden>›</span>}
          <span
            className={cn(i === atual ? "font-semibold text-foreground" : i < atual ? "text-foreground/70" : "text-muted-foreground")}
            aria-current={i === atual ? "step" : undefined}
          >
            {i + 1}. {rotulo}
          </span>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------
// Histórico
// ---------------------------------------------------------------------

export function HistoricoRemessas({ entidadeId, empresa, logoEmpresa }: { entidadeId: string; empresa: string; logoEmpresa: string }) {
  const [aberto, setAberto] = useState(false);
  const [expandida, setExpandida] = useState<string | null>(null);
  const remessas = useQuery({
    queryKey: ["remessas", entidadeId],
    enabled: aberto && !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_remessas", { p_entidade: entidadeId });
      if (error) throw error;
      const lista = data as Remessa[];
      const [gramas, adicionais] = await Promise.all([
        gramasDasCompras([...new Set(lista.flatMap((r) => r.compras))]),
        buscarAdicionais(lista.map((r) => r.id)),
      ]);
      return lista.map((r) => {
        const doAdicional = adicionais.get(r.id) ?? [];
        const g0 = gramasDosAdicionais(doAdicional);
        const total = { ...g0, valor: 0 };
        for (const id of r.compras) {
          const g = gramas.get(id);
          if (!g || g.cancelada) continue;
          total.bruto += g.bruto;
          total.puro += g.puro;
          total.fora += g.fora;
          total.valor += g.valor;
        }
        return { ...r, gramas: total, adicionais: doAdicional.length };
      });
    },
  });
  // Mais de um comprador na lista: mostra de quem é cada remessa.
  const variosCompradores = new Set((remessas.data ?? []).map((r) => r.comprador_id ?? r.comprador)).size > 1;
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAberto(true)}>
        <History className="mr-2 h-4 w-4" />
        Remessas
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        {/* Altura fixa: trocar de aba (Histórico × Avulsas) não muda o tamanho do diálogo. */}
        <DialogContent className="h-[85dvh] max-h-[90dvh] content-start overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Remessas</DialogTitle>
            {/* Só para leitor de tela (o Radix pede uma descrição); na tela, sem texto (14/11/2026). */}
            <DialogDescription className="sr-only">Histórico das remessas e remessas avulsas de conferência.</DialogDescription>
          </DialogHeader>
          {/* Avulsa (9086): base de validação, gramas por teor; não toca em compra nem em remessa. */}
          <Tabs defaultValue="historico">
            <TabsList className="mx-auto flex w-fit">
              <TabsTrigger value="historico">Histórico de remessas</TabsTrigger>
              <TabsTrigger value="avulsas">Remessas avulsas</TabsTrigger>
            </TabsList>
            <TabsContent value="avulsas">
              <AbaAvulsas entidadeId={entidadeId} />
            </TabsContent>
            <TabsContent value="historico">
          {remessas.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : remessas.isError ? (
            <p className="text-sm text-destructive">{(remessas.error as Error).message}</p>
          ) : !remessas.data?.length ? (
            <p className="text-sm text-muted-foreground">Nenhuma remessa registrada ainda.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {remessas.data.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50"
                    onClick={() => setExpandida(expandida === r.id ? null : r.id)}
                    aria-expanded={expandida === r.id}
                  >
                    {expandida === r.id ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="tabular-nums">Nº {r.numero}</b>
                        {(variosCompradores || r.comprador_documento !== CNPJ_AURORA) && <span className="font-medium">{nomeComprador(r)}</span>}
                        <SeloSituacao remessa={r} />
                        {r.metal !== "ouro" && <span className="text-xs text-muted-foreground">{METAL_CURTO[r.metal]}</span>}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {r.situacao === "montada"
                          ? new Date(r.criada_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
                          : fmtData(r.criada_em.slice(0, 10))}
                        {origemRemessa(r)}
                        {r.situacao === "parada" && r.observacao ? ` · ${r.observacao.replace(/ Importada das pastas.*$/, "")}` : ""}
                      </span>
                    </span>
                    <span className="ml-auto shrink-0 text-right tabular-nums">
                      {plural(r.compras.length, "compra", "compras")}
                      {r.adicionais > 0 && ` + ${plural(r.adicionais, "adicional", "adicionais")}`} · <b>{brl(r.gramas.valor)}</b>
                      <span className="block text-xs text-muted-foreground">{textoGramas(r.gramas, r.metal)}</span>
                    </span>
                    {r.incompletas > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="size-3.5" aria-hidden /> {r.incompletas} incompleta{r.incompletas === 1 ? "" : "s"}
                      </span>
                    )}
                  </button>
                  {expandida === r.id && (
                    <DetalheRemessa remessa={r} empresa={empresa} logoEmpresa={logoEmpresa} onExcluida={() => setExpandida(null)} />
                  )}
                </li>
              ))}
            </ul>
          )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  );
}

const SITUACOES_REMESSA = [["montada", "Montada"], ["enviada", "Enviada"], ["parada", "Parada"]] as const;

// Troca manual da situação (9081). Enviada sem data informada fica com a de hoje.
function TrocarSituacao({ remessa }: { remessa: Remessa }) {
  const [gravando, setGravando] = useState(false);
  const gravar = async (situacao: string, enviadaEm?: string) => {
    setGravando(true);
    const { error } = await supabase.rpc("fn_situacao_remessa", { p_remessa: remessa.id, p_situacao: situacao, p_enviada_em: enviadaEm });
    setGravando(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Situação da remessa nº ${remessa.numero} atualizada.`);
    invalidarRemessa();
  };
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className="text-muted-foreground">Situação</span>
      <div role="group" aria-label={`Situação da remessa nº ${remessa.numero}`} className="inline-flex overflow-hidden rounded-md border bg-background">
        {SITUACOES_REMESSA.map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            disabled={gravando}
            aria-pressed={remessa.situacao === valor}
            onClick={() => remessa.situacao !== valor && gravar(valor)}
            className={cn("border-l px-3 py-1 font-medium first:border-l-0 disabled:opacity-50",
              remessa.situacao === valor ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
          >
            {rotulo}
          </button>
        ))}
      </div>
      {remessa.situacao === "enviada" && (
        <label className="flex items-center gap-1.5 text-muted-foreground">
          em
          <Input
            type="date"
            className="h-7 w-36 text-xs text-foreground"
            // A chave refaz o campo quando a data gravada muda; grava ao sair dele.
            key={remessa.enviada_em ?? ""}
            defaultValue={remessa.enviada_em ?? ""}
            disabled={gravando}
            onBlur={(e) => e.target.value && e.target.value !== remessa.enviada_em && gravar("enviada", e.target.value)}
          />
        </label>
      )}
      {gravando && <Loader2 className="size-3.5 animate-spin" aria-label="Gravando" />}
    </div>
  );
}

function DetalheRemessa({ remessa, empresa, logoEmpresa, nova = false, onExcluida }: {
  remessa: Remessa;
  empresa: string;
  logoEmpresa: string;
  nova?: boolean;
  onExcluida?: () => void;
}) {
  const { somenteLeitura } = useAuth();
  const [excluindo, setExcluindo] = useState<"confirmar" | "gravando" | null>(null);
  const [progresso, setProgresso] = useState<[number, number] | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [colando, setColando] = useState(false);
  const aurora = remessa.comprador_documento === CNPJ_AURORA;
  const detalhe = useQuery({
    queryKey: ["remessas", "detalhe", remessa.id],
    queryFn: async () => {
      const [compras, itens] = await Promise.all([
        supabase
          .from("vw_compra")
          .select("id, data, pessoa_nome, cpf, nf_entrada, nf_entrada_chave, situacao, peso_bruto_g, peso_ouro_g, peso_outros_g, gramas_finas_declaradas, composicao, valor_pago")
          .in("id", remessa.compras),
        supabase.from("remessa_compra").select("compra_id, faltando").eq("remessa_id", remessa.id),
      ]);
      if (compras.error) throw compras.error;
      if (itens.error) throw itens.error;
      const faltando = new Map(itens.data.map((i) => [i.compra_id, i.faltando]));
      return compras.data
        .map((c) => ({ ...c, faltando: faltando.get(c.id!) ?? [] }))
        .sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "") || (a.nf_entrada ?? "").localeCompare(b.nf_entrada ?? ""));
    },
  });
  // Ouro adicional sem NF (9085): muda só com a remessa montada, por admin/operador.
  const adicionais = useQuery({
    queryKey: ["remessas", "adicionais", remessa.id],
    queryFn: async () => (await buscarAdicionais([remessa.id])).get(remessa.id) ?? [],
  });
  const listaAdicionais = adicionais.data ?? [];
  const podeMexerAdicional = !somenteLeitura && remessa.situacao === "montada";
  const [gravandoAdicional, setGravandoAdicional] = useState<string | null>(null);
  const handleAdicionar = async (a: Adicional) => {
    setGravandoAdicional("novo");
    const { error } = await supabase.rpc("fn_remessa_adicionar", {
      p_remessa: remessa.id, p_descricao: a.descricao, p_teor: a.teor_id, p_gramas: a.gramas,
    });
    setGravandoAdicional(null);
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success(`${a.descricao} entrou na remessa nº ${remessa.numero}.`);
    invalidarRemessa();
  };
  const handleRemoverAdicional = async (a: Adicional) => {
    if (!a.id) return;
    setGravandoAdicional(a.id);
    const { error } = await supabase.rpc("fn_remessa_remover_adicional", { p_adicional: a.id });
    setGravandoAdicional(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${a.descricao} saiu da remessa nº ${remessa.numero}.`);
    invalidarRemessa();
  };
  const quem = nomeComprador(remessa);
  const handleBaixar = async () => {
    if (!detalhe.data) return;
    try {
      const { avisos } = await baixarRemessaZip({
        compras: detalhe.data.map((c) => ({ id: c.id!, data: c.data, pessoa_nome: c.pessoa_nome, nf_entrada: c.nf_entrada, nf_entrada_chave: c.nf_entrada_chave })),
        adicionais: listaAdicionais,
        nome: `remessa-${nomeDeArquivo(quem)}-${remessa.numero}-${hoje()}`,
        onProgresso: (f, t) => setProgresso([f, t]),
      });
      if (avisos.length) toast.warning(`ZIP baixado; ${plural(avisos.length, "compra", "compras")} com arquivo faltando (LEIA-ME.txt).`);
      else toast.success("ZIP baixado.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setProgresso(null);
    }
  };
  const validas = (detalhe.data ?? []).filter((c) => c.situacao !== "cancelada");
  const gAdicional = gramasDosAdicionais(listaAdicionais);
  const totalDetalhe: Gramas = {
    bruto: validas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), gAdicional.bruto),
    puro: validas.reduce((s, c) => s + (c.gramas_finas_declaradas ?? 0), gAdicional.puro),
    fora: validas.reduce((s, c) => s + (c.peso_outros_g ?? 0), gAdicional.fora),
  };
  const valorDetalhe = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  const handleRelatorio = async () => {
    if (!detalhe.data) return;
    setGerandoPdf(true);
    try {
      const { baixarRelatorioRemessa } = await import("./relatorioRemessa");
      await baixarRelatorioRemessa({
        numero: remessa.numero,
        comprador: quem,
        metal: remessa.metal,
        criadaEm: remessa.criada_em,
        criadaPor: remessa.criada_por,
        situacao: textoSituacao(remessa),
        importada: !remessa.criada_por && !!remessa.observacao?.includes("Importada das pastas"),
        compras: detalhe.data,
        adicionais: listaAdicionais,
        empresa,
        logoEmpresa,
        hoje: hoje(),
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGerandoPdf(false);
    }
  };
  const handleExcluir = async () => {
    setExcluindo("gravando");
    const { error } = await supabase.rpc("fn_excluir_remessa", { p_remessa: remessa.id });
    if (error) {
      toast.error(error.message);
      setExcluindo("confirmar");
      return;
    }
    toast.success(`Remessa nº ${remessa.numero} excluída.`);
    setExcluindo(null);
    invalidarRemessa();
    queryClient.invalidateQueries({ queryKey: ["compras"] });
    onExcluida?.();
  };
  const comOuro = remessa.metal !== "outros";
  const comOutros = remessa.metal !== "ouro";
  return (
    <div className="space-y-2 bg-muted/30 px-3 pb-3 pt-1 text-xs">
      {detalhe.isLoading ? (
        <p className="text-muted-foreground">Carregando…</p>
      ) : detalhe.isError ? (
        <p className="text-destructive">{(detalhe.error as Error).message}</p>
      ) : (
        <>
          {!nova && !somenteLeitura && <TrocarSituacao remessa={remessa} />}
          <ul className="max-h-72 space-y-0.5 overflow-auto">
            {detalhe.data?.map((c) => (
              <li key={c.id} className="tabular-nums">
                {fmtData(c.data)} · {c.pessoa_nome} · NF {c.nf_entrada ?? "—"}
                {" · "}
                <span className="whitespace-nowrap">
                  {comOuro && (c.peso_ouro_g != null ? `${num(c.peso_ouro_g, 1)} g ouro bruto` : "bruto —")}
                  {comOuro && c.gramas_finas_declaradas != null && ` · ${num(c.gramas_finas_declaradas, 2)} g puro`}
                  {comOuro && comOutros && (c.peso_outros_g ?? 0) > 0 && " · "}
                  {comOutros && (c.peso_outros_g ?? 0) > 0 && `${num(c.peso_outros_g!, 1)} g prata/outros`}
                  {!comOutros && (c.peso_outros_g ?? 0) > 0 && (
                    <span className="text-muted-foreground"> (fora: {num(c.peso_outros_g!, 1)} g de prata/outros)</span>
                  )}
                </span>
                {c.situacao === "cancelada" && <span className="ml-1 text-muted-foreground">(cancelada depois)</span>}
                {c.faltando.length > 0 && <span className="ml-1 text-amber-700 dark:text-amber-400">— faltava: {c.faltando.join(", ")}</span>}
              </li>
            ))}
          </ul>
          {(listaAdicionais.length > 0 || podeMexerAdicional) && (
            <div className="space-y-1.5 border-t pt-2">
              <p className="font-medium">Ouro adicional (sem NF)</p>
              <ListaAdicionais lista={listaAdicionais} removendo={gravandoAdicional}
                onRemover={podeMexerAdicional ? (a) => handleRemoverAdicional(a) : undefined} />
              {podeMexerAdicional && (
                <NovoAdicional metal={remessa.metal} onAdicionar={handleAdicionar} gravando={gravandoAdicional === "novo"} />
              )}
            </div>
          )}
          <p className="border-t pt-2 font-medium tabular-nums">
            Total: {plural(validas.length, "compra", "compras")}
            {listaAdicionais.length > 0 && ` + ${plural(listaAdicionais.length, "adicional", "adicionais")}`}
            {" · "}{textoGramas(totalDetalhe, remessa.metal)} · {brl(valorDetalhe)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={nova ? "default" : "outline"} onClick={handleBaixar} disabled={!!progresso || !detalhe.data?.length}>
              {progresso ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {progresso
                ? `Compra ${Math.min(progresso[0] + 1, progresso[1])} de ${progresso[1]}`
                : nova ? "Baixar ZIP da remessa" : "Baixar o ZIP"}
            </Button>
            <Button size="sm" variant="outline" onClick={handleRelatorio} disabled={gerandoPdf || !detalhe.data?.length}>
              {gerandoPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
              Baixar relatório da remessa
            </Button>
            {/* Planilha da Aurora: só na remessa à Aurora (19/11/2026). */}
            {aurora && (
              <Button size="sm" variant="outline" onClick={() => setColando(true)} disabled={!detalhe.data?.length}>
                <ClipboardCopy className="mr-2 h-4 w-4" />
                Copiar para a planilha Aurora
              </Button>
            )}
            {!nova && !somenteLeitura && (
              <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setExcluindo("confirmar")}>
                <Trash2 className="mr-2 h-4 w-4" />
                Excluir remessa
              </Button>
            )}
          </div>
          {!nova && !somenteLeitura && (
            <Dialog open={excluindo !== null} onOpenChange={(aberto) => !aberto && excluindo !== "gravando" && setExcluindo(null)}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Excluir a remessa nº {remessa.numero}?</DialogTitle>
                  <DialogDescription>
                    Remessa de {quem}, com {plural(remessa.compras.length, "compra", "compras")}. As compras voltam para
                    "Não enviado" (as que não estão em outra remessa) e podem entrar numa remessa nova. Os arquivos anexados
                    ficam nas compras. Não dá para desfazer.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter className="gap-2">
                  <Button variant="outline" onClick={() => setExcluindo(null)} disabled={excluindo === "gravando"}>Cancelar</Button>
                  <Button variant="destructive" onClick={handleExcluir} disabled={excluindo === "gravando"}>
                    {excluindo === "gravando" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                    Excluir remessa
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          {aurora && (
            <ColarNaAurora linhas={linhasAurora(detalhe.data ?? [])} aberto={colando} onOpenChange={setColando} />
          )}
        </>
      )}
    </div>
  );
}
