import {
  ArrowLeftRight, ClipboardCheck, FileBarChart, FolderCog, Gem, LayoutDashboard, ListTodo, Paperclip, Scale,
  type LucideIcon,
} from "lucide-react";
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

// `icone` e `curto` são da barra inferior do celular (Layout): ícone + rótulo que cabe
// embaixo dele. Na faixa do desktop vale o `label`.
export type ItemMenu = { to: string; label: string; curto?: string; icone: LucideIcon; papeis: Papel[] };

export const menu: ItemMenu[] = [
  { to: "/", label: "Painel", icone: LayoutDashboard, papeis: LEITORES },
  { to: "/lancamentos", label: "Pagar / Receber", curto: "Pagar/Receber", icone: ArrowLeftRight, papeis: LEITORES },
  { to: "/conciliacao", label: "Conciliação", icone: Scale, papeis: CONTMAX },
  { to: "/compras", label: "Compras", icone: Gem, papeis: LEITORES },
  { to: "/vendas", label: "Vendas", icone: ClipboardCheck, papeis: LEITORES },
  { to: "/relatorios", label: "Relatórios", icone: FileBarChart, papeis: LEITORES },
  { to: "/demandas", label: "Demandas", icone: ListTodo, papeis: TODOS },
  { to: "/remessa", label: "Documentos da remessa", curto: "Remessa", icone: Paperclip, papeis: ["funcionario"] },
  { to: "/cadastros", label: "Cadastros", icone: FolderCog, papeis: CADASTROS },
];

export const pode = (papel: Papel | null, papeis: Papel[]) => !!papel && papeis.includes(papel);

export const rotuloPapel: Record<Papel, string> = {
  admin: "Admin ContMax",
  operador: "Operador ContMax",
  dono: "Dono",
  funcionario: "Funcionário",
};
