import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { queryClient } from "@/lib/queryClient";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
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

// Login operador (só leitura, 9039): só o Dashboard. Qualquer outra tela volta para ele —
// e, mesmo que alguém chegue lá, o banco recusa qualquer escrita dele.
function SoAdmin({ children }: { children: ReactNode }) {
  const { somenteLeitura } = useAuth();
  return somenteLeitura ? <Navigate to="/" replace /> : <>{children}</>;
}

function Inicio() {
  const { somenteLeitura } = useAuth();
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
              <Route path="/lancamentos" element={<SoAdmin><Lancamentos /></SoAdmin>} />
              <Route path="/conciliacao" element={<SoAdmin><Conciliacao /></SoAdmin>} />
              <Route path="/compras" element={<SoAdmin><Compras /></SoAdmin>} />
              <Route path="/compras/nova" element={<SoAdmin><CompraNova /></SoAdmin>} />
              <Route path="/compras/importar" element={<SoAdmin><CompraImportar /></SoAdmin>} />
              <Route path="/vendas" element={<SoAdmin><Vendas /></SoAdmin>} />
              <Route path="/vendas/nova" element={<SoAdmin><VendaNova /></SoAdmin>} />
              <Route path="/vendas/importar" element={<SoAdmin><VendaImportar /></SoAdmin>} />
              <Route path="/transferencias" element={<SoAdmin><Transferencias /></SoAdmin>} />
              <Route path="/relatorios" element={<SoAdmin><Relatorios /></SoAdmin>} />
              <Route path="/cadastros" element={<SoAdmin><Cadastros /></SoAdmin>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" closeButton duration={8000} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
