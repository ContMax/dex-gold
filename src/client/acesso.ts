import type { Papel } from "@/hooks/useAuth";

// Quem abre cada tela (9045). O menu (Layout) e as rotas (App) leem daqui;
// quem garante de verdade é o banco.
export const CONTMAX: Papel[] = ["admin", "operador"];
export const LEITORES: Papel[] = ["admin", "operador", "dono"];
export const SO_ADMIN: Papel[] = ["admin"];
// Cadastros (13/11/2026): admin vê tudo; dono vê Clientes (leitura) e Usuários.
export const CADASTROS: Papel[] = ["admin", "dono"];
export const TODOS: Papel[] = ["admin", "operador", "dono", "funcionario"];
// Documentos da remessa à Aurora (9065): ContMax e o funcionário da Dex anexam.
export const ANEXA_REMESSA: Papel[] = ["admin", "operador", "funcionario"];

export const menu: { to: string; label: string; papeis: Papel[] }[] = [
  { to: "/", label: "Painel", papeis: LEITORES },
  { to: "/lancamentos", label: "Pagar / Receber", papeis: LEITORES },
  { to: "/conciliacao", label: "Conciliação", papeis: CONTMAX },
  { to: "/compras", label: "Compras", papeis: LEITORES },
  { to: "/vendas", label: "Vendas", papeis: LEITORES },
  { to: "/relatorios", label: "Relatórios", papeis: LEITORES },
  { to: "/demandas", label: "Demandas", papeis: TODOS },
  { to: "/remessa", label: "Documentos da remessa", papeis: ["funcionario"] },
  { to: "/cadastros", label: "Cadastros", papeis: CADASTROS },
];

export const pode = (papel: Papel | null, papeis: Papel[]) => !!papel && papeis.includes(papel);

export const rotuloPapel: Record<Papel, string> = {
  admin: "Admin ContMax",
  operador: "Operador ContMax",
  dono: "Dono",
  funcionario: "Funcionário",
};
