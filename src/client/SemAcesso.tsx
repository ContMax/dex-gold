// Início de login sem papel: desativado em Cadastros › Usuários. (O funcionário
// vai direto para as demandas.)
export default function SemAcesso() {
  return (
    <div className="mx-auto max-w-md rounded-lg border bg-background p-6 text-center">
      <h1 className="titulo-pagina">Bem-vindo</h1>
      <p className="mt-2 text-sm text-muted-foreground">Seu login não está ativo no portal. Fale com a ContMax.</p>
    </div>
  );
}
