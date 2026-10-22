import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { rotuloEntidade } from "@/lib/entidade";
import { useEntidade } from "@/hooks/useEntidade";
import type { Papel } from "@/hooks/useAuth";
import { rotuloPapel } from "@/client/acesso";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Cadastros › Usuários (9045): papel, empresas e ativo de cada login. Criar o login
// continua no painel do Supabase — precisa da service role. O e-mail vem de
// auth.users pela fn_usuarios(), que só o admin executa.

type Usuario = { id: string; nome: string; email: string; papel: Papel; ativo: boolean; ultimo_acesso: string | null; entidades: string[] };

const PAPEIS: Papel[] = ["admin", "operador", "dono", "funcionario"];
const DO_CLIENTE = (p: Papel) => p === "dono" || p === "funcionario";

const descricaoPapel: Record<Papel, string> = {
  admin: "O portal inteiro, inclusive Cadastros.",
  operador: "Grava todo o financeiro, menos Cadastros.",
  dono: "Lê o financeiro das empresas marcadas; não grava.",
  funcionario: "Só as demandas dele. Não vê o financeiro.",
};

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "nunca");

export default function Usuarios() {
  const { entidades } = useEntidade();
  const lista = useQuery({
    queryKey: ["cad_usuarios"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_usuarios");
      if (error) throw new Error(error.message);
      return (data ?? []) as Usuario[];
    },
  });
  const [edit, setEdit] = useState<Usuario | null>(null);
  const nomeEnt = (id: string) => {
    const e = entidades.find((x) => x.id === id);
    return e ? rotuloEntidade(e) : "—";
  };

  const salvar = useMutation({
    mutationFn: async (u: Usuario) => {
      const { error } = await supabase.from("usuario").update({ nome: u.nome.trim(), papel: u.papel, ativo: u.ativo }).eq("id", u.id);
      if (error) throw error;
      // Admin e operador veem tudo sem vínculo: as linhas saem para não confundir depois.
      const quer = DO_CLIENTE(u.papel) ? u.entidades : [];
      const tinha = lista.data?.find((x) => x.id === u.id)?.entidades ?? [];
      const sair = tinha.filter((id) => !quer.includes(id));
      const entrar = quer.filter((id) => !tinha.includes(id));
      if (sair.length) {
        const { error: e } = await supabase.from("usuario_entidade").delete().eq("usuario_id", u.id).in("entidade_id", sair);
        if (e) throw e;
      }
      if (entrar.length) {
        const { error: e } = await supabase.from("usuario_entidade").insert(entrar.map((entidade_id) => ({ usuario_id: u.id, entidade_id })));
        if (e) throw e;
      }
    },
    onSuccess: () => {
      toast.success("Salvo.");
      queryClient.invalidateQueries({ queryKey: ["cad_usuarios"] });
      setEdit(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const alternar = (id: string) => edit && setEdit({ ...edit, entidades: edit.entidades.includes(id) ? edit.entidades.filter((x) => x !== id) : [...edit.entidades, id] });
  const semEmpresa = !!edit && DO_CLIENTE(edit.papel) && edit.entidades.length === 0;

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        Login novo: Supabase › Authentication › Users › Add user (com senha e <i>Auto Confirm User</i>). Ele aparece aqui como
        Funcionário, sem empresa — escolha o papel e as empresas.
      </p>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Nome</TableHead><TableHead>E-mail</TableHead><TableHead>Papel</TableHead><TableHead>Empresas</TableHead><TableHead>Último acesso</TableHead><TableHead>Ativo</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {lista.isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
          {lista.error && <TableRow><TableCell colSpan={6} className="text-center text-destructive">{lista.error.message}</TableCell></TableRow>}
          {(lista.data ?? []).map((u) => (
            <TableRow key={u.id} className={u.ativo ? "cursor-pointer" : "cursor-pointer text-muted-foreground"} onClick={() => setEdit(u)}>
              <TableCell>{u.nome}</TableCell>
              <TableCell className="text-sm">{u.email}</TableCell>
              <TableCell>{rotuloPapel[u.papel]}</TableCell>
              <TableCell className="text-sm">
                {DO_CLIENTE(u.papel)
                  ? (u.entidades.length ? u.entidades.map(nomeEnt).join(", ") : <span className="text-amber-700">nenhuma</span>)
                  : <span className="text-muted-foreground">todas</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-sm">{quando(u.ultimo_acesso)}</TableCell>
              <TableCell>{u.ativo ? "sim" : "não"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{edit.nome}</DialogTitle>
              <DialogDescription>{edit.email}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1"><Label>Nome</Label><Input value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} /></div>
              <div className="space-y-1">
                <Label>Papel</Label>
                <Select value={edit.papel} onValueChange={(v) => setEdit({ ...edit, papel: v as Papel })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PAPEIS.map((p) => <SelectItem key={p} value={p}>{rotuloPapel[p]}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{descricaoPapel[edit.papel]}</p>
              </div>
              {DO_CLIENTE(edit.papel) && (
                <fieldset className="space-y-1">
                  <legend className="text-sm font-medium">Empresas</legend>
                  {entidades.map((e) => (
                    <label key={e.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={edit.entidades.includes(e.id)} onChange={() => alternar(e.id)} />
                      {rotuloEntidade(e)}
                    </label>
                  ))}
                  {semEmpresa && <p className="text-xs text-amber-700">Sem empresa marcada, este login não enxerga nenhuma.</p>}
                </fieldset>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} />
                Ativo <span className="text-xs text-muted-foreground">(desativar tira o acesso sem apagar o histórico)</span>
              </label>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button>
              <Button disabled={!edit.nome.trim() || salvar.isPending} onClick={() => salvar.mutate(edit)}>Salvar</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
