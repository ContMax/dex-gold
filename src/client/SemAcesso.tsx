import { useAuth } from "@/hooks/useAuth";

// Início de quem não lê o financeiro: o funcionário do cliente (9045), que só
// trabalha com demandas, e o login desativado (sem papel).
export default function SemAcesso() {
  const { papel } = useAuth();
  return (
    <div className="mx-auto max-w-md rounded-lg border bg-background p-6 text-center">
      <h1 className="titulo-pagina">Bem-vindo</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {papel === "funcionario"
          ? "Seu acesso é ao módulo de demandas, que chega em breve."
          : "Seu login não está ativo no portal. Fale com a ContMax."}
      </p>
    </div>
  );
}
