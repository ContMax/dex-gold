import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { queryClient } from "@/lib/queryClient";
import { AuthProvider, useAuth, type Papel } from "@/hooks/useAuth";
import { ANEXA_REMESSA, CONTMAX, LEITORES, SO_ADMIN, TODOS, pode } from "@/client/acesso";
import Demandas from "@/client/demandas/Demandas";
import DocumentosRemessa from "@/client/remessa/DocumentosRemessa";
import SemAcesso from "@/client/SemAcesso";
import { EntidadeProvider } from "@/hooks/useEntidade";
import { PeriodoProvider } from "@/hooks/usePeriodo";
import Layout from "@/components/Layout";
import Login from "@/pages/Login";
import Painel from "@/pages/Painel";
import Lancamentos from "@/pages/Lancamentos";
import Conciliacao from "@/pages/Conciliacao";
import Compras from "@/pages/Compras";
import CompraNova from "@/pages/CompraNova";
import CompraImportar from "@/pages/CompraImportar";
import Vendas from "@/pages/Vendas";
import VendaNova from "@/pages/VendaNova";
import VendaImportar from "@/pages/VendaImportar";
import Cadastros from "@/pages/Cadastros";
import Relatorios from "@/pages/Relatorios";
import Transferencias from "@/pages/Transferencias";
import Dashboard from "@/client/Dashboard";

// Tela fora do papel volta para o início (mapa em src/client/acesso.ts). Mesmo que
// alguém chegue lá, o banco recusa o que o papel não pode (9045).
function Exige({ papeis, children }: { papeis: Papel[]; children: ReactNode }) {
  const { papel } = useAuth();
  return pode(papel, papeis) ? <>{children}</> : <Navigate to="/" replace />;
}

function Inicio() {
  const { papel, somenteLeitura } = useAuth();
  if (papel === "funcionario") return <Navigate to="/demandas" replace />;
  if (!pode(papel, LEITORES)) return <SemAcesso />;
  return somenteLeitura ? <Dashboard /> : <Painel />;
}

function Protegido() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <Login />;
  return (
    <EntidadeProvider>
      <PeriodoProvider>
        <Layout />
      </PeriodoProvider>
    </EntidadeProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Protegido />}>
              <Route path="/" element={<Inicio />} />
              <Route path="/lancamentos" element={<Exige papeis={LEITORES}><Lancamentos /></Exige>} />
              <Route path="/conciliacao" element={<Exige papeis={CONTMAX}><Conciliacao /></Exige>} />
              <Route path="/compras" element={<Exige papeis={LEITORES}><Compras /></Exige>} />
              <Route path="/compras/nova" element={<Exige papeis={CONTMAX}><CompraNova /></Exige>} />
              <Route path="/compras/importar" element={<Exige papeis={CONTMAX}><CompraImportar /></Exige>} />
              <Route path="/vendas" element={<Exige papeis={LEITORES}><Vendas /></Exige>} />
              <Route path="/vendas/nova" element={<Exige papeis={CONTMAX}><VendaNova /></Exige>} />
              <Route path="/vendas/importar" element={<Exige papeis={CONTMAX}><VendaImportar /></Exige>} />
              <Route path="/transferencias" element={<Exige papeis={CONTMAX}><Transferencias /></Exige>} />
              <Route path="/relatorios" element={<Exige papeis={LEITORES}><Relatorios /></Exige>} />
              <Route path="/cadastros" element={<Exige papeis={SO_ADMIN}><Cadastros /></Exige>} />
              <Route path="/demandas" element={<Exige papeis={TODOS}><Demandas /></Exige>} />
              <Route path="/remessa" element={<Exige papeis={ANEXA_REMESSA}><DocumentosRemessa /></Exige>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" closeButton duration={8000} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
