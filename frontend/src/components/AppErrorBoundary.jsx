import Button from "./ui/Button";
import { Component } from "react";
import { createPortal } from "react-dom";

class AppErrorBoundary extends Component {
  state = { falhou: false };

  static getDerivedStateFromError() {
    return { falhou: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    if (this.state.falhou) {
      const recuperacao = (
        <section className={this.props.interno ? "page" : "app-error-recovery"} role="alert" aria-labelledby="app-error-title">
          <div className="panel">
            <h1 id="app-error-title">Não foi possível abrir esta tela</h1>
            <p>A aplicação pode ter sido atualizada. Recarregue a página para tentar novamente.</p>
            <Button startIcon="atualizar" type="button" autoFocus onClick={() => window.location.reload()}>Recarregar página</Button>
          </div>
        </section>
      );
      return this.props.interno ? recuperacao : createPortal(recuperacao, document.body);
    }
    return this.props.children;
  }
}

export default AppErrorBoundary;
