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
import InicioDono from "@/client/InicioDono";

// Login de consulta (9037): só as telas de leitura. O resto volta para o Início —
// e, mesmo que alguém chegue lá, o banco recusa qualquer escrita dele.
function SoOperador({ children }: { children: ReactNode }) {
  const { somenteLeitura } = useAuth();
  return somenteLeitura ? <Navigate to="/" replace /> : <>{children}</>;
}

function Inicio() {
  const { somenteLeitura } = useAuth();
  return somenteLeitura ? <InicioDono /> : <Painel />;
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
              <Route path="/lancamentos" element={<Lancamentos />} />
              <Route path="/conciliacao" element={<SoOperador><Conciliacao /></SoOperador>} />
              <Route path="/compras" element={<SoOperador><Compras /></SoOperador>} />
              <Route path="/compras/nova" element={<SoOperador><CompraNova /></SoOperador>} />
              <Route path="/compras/importar" element={<SoOperador><CompraImportar /></SoOperador>} />
              <Route path="/vendas" element={<Vendas />} />
              <Route path="/vendas/nova" element={<SoOperador><VendaNova /></SoOperador>} />
              <Route path="/vendas/importar" element={<SoOperador><VendaImportar /></SoOperador>} />
              <Route path="/transferencias" element={<SoOperador><Transferencias /></SoOperador>} />
              <Route path="/relatorios" element={<Relatorios />} />
              <Route path="/cadastros" element={<SoOperador><Cadastros /></SoOperador>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" closeButton duration={8000} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
