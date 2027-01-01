// Uma rejeição interrompe também quem compõe operações na mesma transação.
// O chamador HTTP traduz o código. Erros nativos do PostgreSQL seguem intactos.
class ErroCadastro extends Error {
  constructor(codigo, mensagem = codigo) {
    super(mensagem);
    this.codigo = codigo;
  }
}

module.exports = { ErroCadastro };
