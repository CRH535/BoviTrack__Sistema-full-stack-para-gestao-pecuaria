import { useCallback, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import CarregamentoPainel from "../components/CarregamentoPainel";
import { useAuth } from "./useAuth";

function ProtectedRoute() {
  const { usuario, autenticado, carregando } = useAuth();
  const location = useLocation();
  const [entradaConcluida, setEntradaConcluida] = useState(false);
  const concluirEntrada = useCallback(() => setEntradaConcluida(true), []);

  if (!carregando && !autenticado) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const carregandoPainel = carregando || !entradaConcluida;

  return (
    <>
      <CarregamentoPainel ativo={carregandoPainel} />
      {autenticado && (
        <div key={usuario.id} inert={carregandoPainel}>
          <Outlet context={concluirEntrada} />
        </div>
      )}
    </>
  );
}

export default ProtectedRoute;
