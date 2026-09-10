import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Confirmação antes de excluir.
 *
 * Exclusão é a única operação destrutiva do sistema — todo o resto ou é
 * inserção, ou é mudança de situação com motivo. Por isso o diálogo **nomeia o
 * registro** em vez de perguntar "tem certeza?": quem clica precisa ver o que
 * vai sumir, não confirmar no automático.
 *
 * Usa o `Dialog` que já existe. Não há `AlertDialog` em `src/components/ui/` —
 * são dez primitivos por decisão do projeto, e não é o caso de somar um.
 */
export function ConfirmarExclusao({
  aberto,
  onFechar,
  onConfirmar,
  oQue,
  nome,
  processando,
  aviso,
}: {
  aberto: boolean;
  onFechar: () => void;
  onConfirmar: () => void;
  /** O tipo do registro: "o fornecedor", "a entidade". */
  oQue: string;
  /** Como o registro se chama, para a pessoa reconhecer. */
  nome: string;
  processando?: boolean;
  /** Texto extra quando houver consequência que valha dizer. */
  aviso?: string;
}) {
  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            Excluir {oQue}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 pt-1">
              <p>
                Vai ser excluído: <strong className="text-foreground">{nome}</strong>
              </p>
              <p>Isso não tem volta.</p>
              {aviso && <p className="text-xs">{aviso}</p>}
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onFechar} disabled={processando}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={onConfirmar} disabled={processando}>
            {processando ? "Excluindo…" : "Excluir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
