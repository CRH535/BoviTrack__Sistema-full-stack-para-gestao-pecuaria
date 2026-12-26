import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { rotaRedefinicao } from "../auth/recuperacao-senha";
import { useAuth } from "../auth/useAuth";
import LayoutAcesso from "../components/LayoutAcesso";
import PasswordInput from "../components/PasswordInput";
import Button from "../components/ui/Button";
import Icone from "../components/Icone";

function IndicadorSenha({ senha }) {
  const variedade = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((tipo) => tipo.test(senha)).length;
  const nivel = !senha ? 0 : senha.length < 8 || new Set(senha).size < 5 ? 1
    : senha.length >= 14 && variedade >= 3 ? 3 : 2;
  return (
    <div className="recovery-strength" id="forca-senha" data-nivel={nivel}>
      <span aria-hidden="true"><i /><i /><i /></span>
      {nivel > 0 && <strong aria-live="polite">{["", "Fraca", "Média", "Forte"][nivel]}</strong>}
      <small>Use pelo menos 8 caracteres. Prefira uma frase longa e exclusiva.</small>
    </div>
  );
}

function FormularioSenha({ acesso, concluir }) {
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function salvar(evento) {
    evento.preventDefault();
    if (enviando) return;
    if (senha.length < 8) return setErro("Use pelo menos 8 caracteres.");
    if (senha !== confirmacao) return setErro("As senhas não coincidem.");
    setErro("");
    setEnviando(true);
    const resultado = await acesso.salvar(senha);
    if (resultado?.erro) {
      setErro(resultado.erro);
      setEnviando(false);
    } else if (resultado) {
      concluir(resultado);
    }
  }

  return (
    <LayoutAcesso
      destaque="Recuperação de senha"
      titulo="Crie uma nova senha"
      descricao="Escolha uma senha diferente da anterior e confirme para continuar."
    >
      {erro && <p role="alert" className="form-message">{erro}</p>}
      <form onSubmit={salvar}>
        <label htmlFor="nova-senha">Nova senha</label>
        <PasswordInput
          id="nova-senha" name="senha" rotulo="nova senha" autoComplete="new-password"
          placeholder="Digite sua nova senha" required minLength={8} readOnly={enviando}
          aria-describedby="forca-senha" value={senha} onChange={(e) => setSenha(e.target.value)}
        />
        <IndicadorSenha senha={senha} />
        <label htmlFor="confirmar-nova-senha">Confirmar nova senha</label>
        <PasswordInput
          id="confirmar-nova-senha" name="confirmacao" rotulo="confirmação de senha"
          autoComplete="new-password" placeholder="Digite a senha novamente"
          required minLength={8} readOnly={enviando} value={confirmacao}
          onChange={(e) => setConfirmacao(e.target.value)}
        />
        <Button type="submit" startIcon="bloqueio" loading={enviando}>
          {enviando ? "Salvando..." : "Redefinir senha"}
        </Button>
      </form>
      {!enviando && <p className="auth-switch"><Link to="/login">Voltar ao login</Link></p>}
    </LayoutAcesso>
  );
}

export default function RedefinirSenha() {
  const { recuperacao, carregando, autenticado } = useAuth();
  const [acesso, setAcesso] = useState(null);
  const [resultado, setResultado] = useState(null);
  const { hash, search } = useLocation();
  const navegar = useNavigate();

  useEffect(() => {
    // Mudanças de fragmento na mesma aba não reinicializam o SDK.
    if (hash || search) navegar(rotaRedefinicao, { replace: true });
    if (autenticado) recuperacao.descartarCodigo();
  }, [hash, search, navegar, autenticado, recuperacao]);

  useEffect(() => {
    if (carregando || autenticado || resultado) return;
    let ativo = true;
    let sessao;
    let prazo;
    const expirar = () => setResultado({ expirada: true });
    // Espere a montagem definitiva no StrictMode antes de consumir o código único.
    const inicio = setTimeout(async () => {
      sessao = await recuperacao.abrir();
      if (!ativo) return sessao?.fechar();
      if (!sessao || !(sessao.limite > Date.now())) return expirar();
      prazo = setTimeout(expirar, sessao.limite - Date.now());
      setAcesso(sessao);
    }, 0);
    window.addEventListener("pagehide", expirar);
    return () => {
      ativo = false;
      clearTimeout(inicio);
      clearTimeout(prazo);
      window.removeEventListener("pagehide", expirar);
      sessao?.fechar();
    };
  }, [recuperacao, carregando, autenticado, resultado]);

  if (autenticado || resultado?.expirada) {
    return (
      <LayoutAcesso
        destaque="Recuperação de senha"
        titulo={autenticado ? "Já existe uma sessão aberta" : "Link inválido ou expirado"}
        descricao={<span role="alert">{autenticado
          ? "Saia da sua conta antes de solicitar um novo link de recuperação."
          : "Solicite um novo link e abra-o no mesmo navegador e dispositivo em que fez o pedido."}</span>}
      >
        <Link className="recovery-action" to={autenticado ? "/" : "/recuperar-senha"} replace>
          {autenticado ? "Voltar ao painel" : "Solicitar novo link"}
        </Link>
        {!autenticado && <p className="auth-switch"><Link to="/login" replace>Voltar ao login</Link></p>}
      </LayoutAcesso>
    );
  }

  if (resultado?.sucesso) {
    return (
      <LayoutAcesso
        destaque={<><Icone nome="concluir" /> Recuperação concluída</>}
        titulo="Senha alterada com sucesso"
        descricao={<span role="status">Entre no BoviTrack com sua nova senha.</span>}
      >
        {!resultado.encerrada && (
          <p className="form-message" role="alert">Não foi possível confirmar o encerramento da sessão no servidor.</p>
        )}
        <Link className="recovery-action" to="/login" replace>Voltar ao login</Link>
      </LayoutAcesso>
    );
  }

  if (!acesso || carregando) {
    return (
      <LayoutAcesso destaque="Recuperação de senha" titulo="Verificando o link" descricao="Aguarde um momento." />
    );
  }
  return <FormularioSenha acesso={acesso} concluir={setResultado} />;
}
