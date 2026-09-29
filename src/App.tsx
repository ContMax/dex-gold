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
              <Route path="/" element={<Painel />} />
              <Route path="/lancamentos" element={<Lancamentos />} />
              <Route path="/conciliacao" element={<Conciliacao />} />
              <Route path="/compras" element={<Compras />} />
              <Route path="/compras/nova" element={<CompraNova />} />
              <Route path="/compras/importar" element={<CompraImportar />} />
              <Route path="/vendas" element={<Vendas />} />
              <Route path="/vendas/nova" element={<VendaNova />} />
              <Route path="/vendas/importar" element={<VendaImportar />} />
              <Route path="/transferencias" element={<Transferencias />} />
              <Route path="/relatorios" element={<Relatorios />} />
              <Route path="/cadastros" element={<Cadastros />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" closeButton duration={8000} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
