import { Suspense, useCallback, useEffect, useState } from "react";
import { Link, Outlet, useLocation, useMatch, useNavigate, useOutletContext } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import AppSidebar from "./AppSidebar";
import AppErrorBoundary from "./AppErrorBoundary";
import { Carregamento } from "./ui/Estado";
import Icone from "./Icone";

function ConteudoRota() {
  const entrada = useOutletContext();
  const { concluirEntrada, carregandoPainel } = entrada;
  const painel = useMatch("/");
  const ficha = useMatch("/animais/:id");
  const importacao = useMatch("/animais/importar");
  const aguardaDados = Boolean(painel || (ficha && !importacao));

  useEffect(() => {
    if (!aguardaDados) concluirEntrada();
  }, [concluirEntrada, aguardaDados]);

  useEffect(() => {
    if (!carregandoPainel && document.activeElement === document.body) {
      document.getElementById("conteudo-principal")?.focus();
    }
  }, [carregandoPainel]);

  return <Outlet context={entrada} />;
}

export default function LayoutApp() {
  const { usuario, logout } = useAuth();
  const { concluirEntrada, carregandoPainel } = useOutletContext();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const [busca, setBusca] = useState("");
  const fechar = useCallback(() => setMenu(false), []);
  function sair() {
    if (!window.dispatchEvent(new Event("bovitrack:antes-de-sair", { cancelable: true }))) return;
    void logout();
    navigate("/login", { replace: true });
  }
  function pesquisar(event) {
    event.preventDefault();
    navigate(`/animais?busca=${encodeURIComponent(busca.trim())}`);
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#conteudo-principal">
        Pular para o conteúdo
      </a>
      <AppSidebar
        usuario={usuario}
        sair={sair}
        aberto={menu}
        onFechar={fechar}
      />
      <section className="app-main">
        <header className="topbar">
          <button
            className="icon-button menu-toggle"
            type="button"
            aria-label="Abrir menu"
            aria-expanded={menu}
            aria-controls="menu-mobile"
            onClick={() => setMenu(true)}
          >
            <Icone nome="menu" />
          </button>
          <form className="topbar-search" role="search" onSubmit={pesquisar}>
            <Icone nome="busca" />
            <input
              type="search"
              aria-label="Buscar animal por nome ou brinco"
              placeholder="Buscar animal por nome ou brinco..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <button type="submit" aria-label="Pesquisar animais">
              <Icone nome="seta" />
            </button>
          </form>
          <time
            className="topbar-date"
            dateTime={new Date().toLocaleDateString("en-CA")}
          >
            {new Date().toLocaleDateString("pt-BR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </time>
          <Link
            className="topbar-user"
            to="/minha-conta"
            aria-label="Abrir minha conta"
          >
            <span className="user-avatar" aria-hidden="true">
              {usuario.nome?.charAt(0).toUpperCase()}
            </span>
            <span className="user-details">
              <strong>{usuario.nome}</strong>
              <small>
                {usuario.perfil === "admin"
                  ? "Visão administrativa"
                  : "Gestão do rebanho"}
              </small>
            </span>
          </Link>
        </header>
        <main id="conteudo-principal" className="page-content" tabIndex={-1}>
          <AppErrorBoundary key={pathname} interno onError={concluirEntrada}>
            <Suspense fallback={carregandoPainel ? null : <Carregamento texto="Carregando tela..." />}>
              <ConteudoRota />
            </Suspense>
          </AppErrorBoundary>
        </main>
      </section>
    </div>
  );
}
