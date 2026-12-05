import Button from "../components/ui/Button";
import useMensagem from "../hooks/useMensagem";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/useAuth";
import ConfirmacaoExclusao from "../components/ConfirmacaoExclusao";
import VoltarInicio from "../components/VoltarInicio";
import api from "../services/api";
import PasswordInput from "../components/PasswordInput";
import useFocoFormulario from "../hooks/useFocoFormulario";

const formularioInicial = {
  nome: "",
  email: "",
  senha: "",
  confirmarSenha: "",
};

function Usuarios() {
  const [formularioRef, focarFormulario] = useFocoFormulario();
  const [usuarios, setUsuarios] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erroLista, setErroLista] = useState(false);
  const [formulario, setFormulario] = useState(formularioInicial);
  const [modo, setModo] = useState(null);
  const [editandoId, setEditandoId] = useState(null);
  const [mensagem, setMensagem, erroMensagem, limparErro] = useMensagem();
  const [salvando, setSalvando] = useState(false);
  const [usuarioParaExcluir, setUsuarioParaExcluir] = useState(null);
  const [excluindo, setExcluindo] = useState(false);
  const [impactoExclusao, setImpactoExclusao] = useState(null);
  const [carregandoImpacto, setCarregandoImpacto] = useState(false);
  const [erroImpacto, setErroImpacto] = useState("");
  const [erroEnvio, setErroEnvio] = useState("");
  const [alterando, setAlterando] = useState(false);
  const trava = useRef(false);
  const previaAtual = useRef(0);
  const { usuario: administrador, reautenticar } = useAuth();
  const [pendente, setPendente] = useState(null);
  const [senhaLogin, setSenhaLogin] = useState("");
  const [autenticando, setAutenticando] = useState(false);
  const [loginConfirmado, setLoginConfirmado] = useState(false);
  const ocupado = salvando || excluindo || alterando || carregandoImpacto || Boolean(pendente);

  function tratarReautenticacao(erro, operacao) {
    if (erro.response?.data?.codigo !== "REAUTENTICACAO_NECESSARIA") return false;
    previaAtual.current += 1;
    setUsuarioParaExcluir(null);
    setImpactoExclusao(null);
    setErroImpacto("");
    setErroEnvio("");
    setSenhaLogin("");
    setCarregandoImpacto(false);
    setLoginConfirmado(false);
    setPendente({ ...operacao, administradorId: administrador.id });
    setMensagem("Entre novamente com a mesma conta para continuar. A operação ainda precisa de confirmação.", true);
    return true;
  }

  async function confirmarLogin(evento) {
    evento.preventDefault();
    if (trava.current) return;
    trava.current = true;
    setAutenticando(true);
    try {
      await reautenticar(senhaLogin);
      setLoginConfirmado(true);
      setMensagem("Login confirmado. Retome a operação e revise a confirmação.");
    } catch (erro) {
      setMensagem(erro.message, true);
    } finally {
      setSenhaLogin("");
      setAutenticando(false);
      trava.current = false;
    }
  }

  async function retomarOperacao() {
    if (!loginConfirmado || pendente?.administradorId !== administrador.id) return;
    const operacao = pendente;
    setPendente(null);
    if (operacao.tipo === "excluir") await abrirExclusaoUsuario(operacao.usuario);
    else await alterarSituacao(operacao.usuario);
  }

  const carregarUsuarios = useCallback(
    () =>
      api
        .getAll("/usuarios")
        .then((resposta) => {
          setUsuarios(resposta.data);
        })
        .catch((erro) => {
          setErroLista(true);
          setMensagem(
            erro.response?.data?.mensagem || "Erro ao carregar usuários",
            true,
          );
        })
        .finally(() => {
          setCarregando(false);
        }),
    [setMensagem],
  );
  function recarregarUsuarios() {
    limparErro();
    setCarregando(true);
    setErroLista(false);

    return carregarUsuarios();
  }

  useEffect(() => {
    carregarUsuarios();
  }, [carregarUsuarios]);

  function atualizarCampo(evento) {
    const { name, value } = evento.target;
    setFormulario((atual) => ({ ...atual, [name]: value }));
  }

  function abrirNovoUsuario() {
    focarFormulario();
    setFormulario(formularioInicial);
    setEditandoId(null);
    setModo("novo");
    setMensagem("");
  }

  function abrirEdicao(usuario) {
    focarFormulario();
    setFormulario({
      nome: usuario.nome,
      email: usuario.email,
      senha: "",
      confirmarSenha: "",
    });
    setEditandoId(usuario.id);
    setModo("editar");
    setMensagem("");
  }

  function fecharFormulario() {
    setFormulario(formularioInicial);
    setEditandoId(null);
    setModo(null);
  }

  async function salvarUsuario(evento) {
    evento.preventDefault();
    if (trava.current || ocupado) return;
    setMensagem("");

    const nome = formulario.nome.trim();
    const email = formulario.email.trim();

    if (!nome || !email) {
      setMensagem("Nome e email são obrigatórios.");
      return;
    }

    if (modo === "novo") {
      if (!formulario.senha) {
        setMensagem("A senha é obrigatória.");
        return;
      }

      if (formulario.senha.length < 8) {
        setMensagem("A senha deve possuir pelo menos 8 caracteres.");
        return;
      }

      if (formulario.senha !== formulario.confirmarSenha) {
        setMensagem("A senha e a confirmação devem ser iguais.");
        return;
      }
    }

    trava.current = true;
    setSalvando(true);

    try {
      if (modo === "novo") {
        await api.post("/usuarios", { nome, email, senha: formulario.senha });
        setMensagem("Usuário criado com sucesso.");
      } else {
        await api.put(`/usuarios/${editandoId}`, { nome, email });
        setMensagem("Usuário atualizado com sucesso.");
      }

      fecharFormulario();
      await recarregarUsuarios();
    } catch (erro) {
      setMensagem(
        erro.response?.data?.mensagem || "Erro ao salvar usuário",
        true,
      );
    } finally {
      setSalvando(false);
      trava.current = false;
    }
  }

  async function alterarSituacao(usuario) {
    if (trava.current) return;
    const acao = usuario.ativo ? "desativar" : "ativar";
    const confirmar = window.confirm(
      `Tem certeza que deseja ${acao} ${usuario.nome}?`,
    );

    if (!confirmar) return;
    trava.current = true;
    setAlterando(true);
    try {
      const resposta = await api.put(`/usuarios/${usuario.id}/ativo`, {
        ativo: !usuario.ativo,
      });
      setMensagem(resposta.data.mensagem);
      await recarregarUsuarios();
    } catch (erro) {
      if (tratarReautenticacao(erro, { tipo: "situacao", usuario })) return;
      setMensagem(
        erro.response?.data?.mensagem || "Erro ao alterar situação do usuário",
        true,
      );
    } finally {
      trava.current = false;
      setAlterando(false);
    }
  }

  async function excluirUsuario() {
    if (trava.current || !usuarioParaExcluir || !impactoExclusao || carregandoImpacto || erroImpacto) return;

    trava.current = true;
    setExcluindo(true);
    setErroEnvio("");
    setMensagem("");

    try {
      const resposta = await api.delete(`/usuarios/${usuarioParaExcluir.id}`, { data: { confirmacao: "EXCLUIR" } });
      setMensagem(resposta.data.mensagem);
      setUsuarioParaExcluir(null);
      setImpactoExclusao(null);
      await recarregarUsuarios();
    } catch (erro) {
      if (tratarReautenticacao(erro, { tipo: "excluir", usuario: usuarioParaExcluir })) return;
      setErroEnvio(
        erro.response?.data?.mensagem || "Erro ao excluir usuário",
      );
    } finally {
      setExcluindo(false);
      trava.current = false;
    }
  }

  async function abrirExclusaoUsuario(usuario) {
    if (trava.current) return;
    const requisicao = ++previaAtual.current;
    setUsuarioParaExcluir(usuario);
    setImpactoExclusao(null);
    setErroImpacto("");
    setErroEnvio("");
    setCarregandoImpacto(true);

    try {
      const resposta = await api.get(
        `/usuarios/${usuario.id}/exclusao-preview`,
      );
      if (requisicao !== previaAtual.current) return;
      setImpactoExclusao(resposta.data);
      setCarregandoImpacto(false);
    } catch (erro) {
      if (requisicao !== previaAtual.current) return;
      if (tratarReautenticacao(erro, { tipo: "excluir", usuario })) return;
      setErroImpacto(
        erro.response?.data?.mensagem ||
          "Não foi possível verificar os registros relacionados.",
      );
      setCarregandoImpacto(false);
    } finally {
      if (requisicao === previaAtual.current) setCarregandoImpacto(false);
    }
  }

  function fecharExclusaoUsuario() {
    if (excluindo) return;
    previaAtual.current += 1;
    setUsuarioParaExcluir(null);
    setImpactoExclusao(null);
    setCarregandoImpacto(false);
    setErroImpacto("");
    setErroEnvio("");
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">Administração</span>
          <h1>Usuários</h1>
          <p>Gerencie as contas de produtores que utilizam o BoviTrack.</p>
        </div>

        <div className="page-header-actions">
          {!modo && (
            <Button startIcon="mais" type="button" onClick={abrirNovoUsuario} disabled={ocupado}>
              Novo usuário
            </Button>
          )}
          <VoltarInicio />
        </div>
      </header>

      {mensagem && (
        <p
          className={`notice user-message${erroMensagem ? " notice-error" : ""}`}
          role={erroMensagem ? "alert" : "status"}
        >
          {mensagem}
        </p>
      )}

      {pendente && pendente.administradorId === administrador.id && (
        <section className="panel admin-reauth" aria-label="Entrar novamente">
          <h2>Confirme seu login</h2>
          <p>Entre novamente como {administrador.email}. Você continuará em /usuarios e deverá confirmar a operação.</p>
          {!loginConfirmado ? (
            <form onSubmit={confirmarLogin}>
              <label htmlFor="senha-reautenticacao">Senha da conta administrativa</label>
              <PasswordInput id="senha-reautenticacao" value={senhaLogin} onChange={(evento) => setSenhaLogin(evento.target.value)} autoComplete="current-password" disabled={autenticando} required />
              <Button type="submit" disabled={autenticando} loading={autenticando}>Entrar novamente</Button>
            </form>
          ) : <Button type="button" onClick={retomarOperacao}>Retomar operação</Button>}
          <Button type="button" className="button-secondary" disabled={autenticando} onClick={() => { setPendente(null); setSenhaLogin(""); setMensagem(""); }}>Cancelar operação</Button>
        </section>
      )}

      {modo && (
        <form ref={formularioRef} className="panel user-form" onSubmit={salvarUsuario}>
          <fieldset className="form-fields" disabled={salvando}>
            <h2>{modo === "novo" ? "Novo usuário" : "Editar usuário"}</h2>

            <label htmlFor="usuario-nome">Nome</label>
            <input
              id="usuario-nome"
              name="nome"
              type="text"
              value={formulario.nome}
              onChange={atualizarCampo}
              maxLength="120"
              required
            />

            <label htmlFor="usuario-email">Email</label>
            <input
              id="usuario-email"
              name="email"
              type="email"
              value={formulario.email}
              onChange={atualizarCampo}
              maxLength="255"
              required
            />

            {modo === "novo" && (
              <>
                <label htmlFor="usuario-senha">Senha</label>
                <PasswordInput
                  id="usuario-senha"
                  name="senha"
                  value={formulario.senha}
                  onChange={atualizarCampo}
                  minLength="8"
                  autoComplete="new-password"
                  required
                />

                <label htmlFor="usuario-confirmar-senha">Confirmar senha</label>
                <PasswordInput
                  id="usuario-confirmar-senha"
                  name="confirmarSenha"
                  rotulo="confirmar senha"
                  value={formulario.confirmarSenha}
                  onChange={atualizarCampo}
                  minLength="8"
                  autoComplete="new-password"
                  required
                />
              </>
            )}

            <div className="form-actions">
              <Button startIcon="salvar" loading={salvando} type="submit" disabled={salvando}>
                {salvando ? "Salvando..." : "Salvar"}
              </Button>
              <Button startIcon="fechar"
                className="button-secondary"
                type="button"
                onClick={fecharFormulario}
              >
                Cancelar
              </Button>
            </div>
          </fieldset>
        </form>
      )}

      <div className="section-heading">
        <div>
          <span className="eyebrow">Contas</span>
          <h2>Usuários cadastrados</h2>
        </div>
        <span className="count-badge">
          {carregando || erroLista ? "\u2014" : usuarios.length}
        </span>
      </div>

      {carregando && <p role="status">Carregando contas...</p>}
      {erroLista && (
        <Button startIcon="atualizar" type="button" onClick={recarregarUsuarios}>
          Tentar novamente
        </Button>
      )}
      <div
        hidden={carregando || erroLista}
        className="panel users-table-wrapper"
      >
        <table className="users-table">
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col">Email</th>
              <th scope="col">Perfil</th>
              <th scope="col">Situação</th>
              <th scope="col">Ações</th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((usuario) => (
              <tr key={usuario.id}>
                <td data-label="Nome">{usuario.nome}</td>
                <td data-label="Email">{usuario.email}</td>
                <td data-label="Perfil">
                  {usuario.perfil === "admin" ? "Admin" : "Usuário"}
                </td>
                <td data-label="Situação">
                  {usuario.ativo ? "Ativo" : "Inativo"}
                </td>
                <td className="user-actions" data-label="Ações">
                  <Button startIcon="editar"
                    className="button-secondary button-small"
                    type="button"
                    onClick={() => abrirEdicao(usuario)}
                    disabled={ocupado}
                  >
                    Editar
                  </Button>

                  {usuario.perfil === "usuario" && (
                    <>
                      <Button startIcon="bloqueio"
                        className="button-small"
                        type="button"
                        onClick={() => alterarSituacao(usuario)}
                        disabled={ocupado}
                      >
                        {usuario.ativo ? "Desativar" : "Ativar"}
                      </Button>
                      <Button startIcon="excluir"
                        className="button-danger button-small"
                        type="button"
                        onClick={() => abrirExclusaoUsuario(usuario)}
                        disabled={ocupado}
                      >
                        Excluir usuário
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!carregando && !erroLista && usuarios.length === 0 && (
        <p>Nenhum usuário cadastrado.</p>
      )}

      <ConfirmacaoExclusao
        key={usuarioParaExcluir?.id || "fechado"}
        aberto={Boolean(usuarioParaExcluir)}
        titulo={`Excluir ${usuarioParaExcluir?.nome || "usuário"}?`}
        mensagem="Esta ação é permanente. Revise a conta e todos os dados vinculados que serão apagados."
        impacto={impactoExclusao}
        impactoObrigatorio
        confirmacaoExigida="EXCLUIR"
        carregandoImpacto={carregandoImpacto}
        erroImpacto={erroImpacto}
        erroEnvio={erroEnvio}
        onRecarregarImpacto={() => abrirExclusaoUsuario(usuarioParaExcluir)}
        processando={excluindo}
        rotuloConfirmar="Excluir usuário e registros"
        rotuloProcessando="Excluindo usuário e registros..."
        onCancelar={fecharExclusaoUsuario}
        onConfirmar={excluirUsuario}
      />
    </div>
  );
}

export default Usuarios;
