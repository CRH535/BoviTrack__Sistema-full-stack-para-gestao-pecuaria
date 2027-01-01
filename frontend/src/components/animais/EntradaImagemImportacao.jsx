import { useEffect, useRef, useState } from "react";
import Button from "../ui/Button";
import { abrirImagemOcr } from "../../utils/importacao/ocrImagem.js";
import "../../styles/importacao-imagem.css";

function mensagemErro(erro) {
  if (erro?.name === "AbortError") return "";
  const detalhe = erro?.message?.toLocaleLowerCase("pt-BR") ?? "";
  if (detalhe.includes("somente imagens")) {
    return "Selecione uma imagem PNG ou JPEG.";
  }
  if (detalhe.includes("até 10 mib")) return "A imagem excede o limite de 10 MiB.";
  if (detalhe.includes("8 milhões") || detalhe.includes("8192 pixels")) {
    return "A imagem excede o limite de 8 milhões de pixels ou 8192 pixels por lado.";
  }
  if (detalhe.includes("conteúdo do arquivo não corresponde") ||
      detalhe.includes("não foi possível abrir a imagem") || detalhe.includes("imagem íntegro")) {
    return "O arquivo não contém uma imagem PNG ou JPEG válida. Confira o formato e tente novamente.";
  }
  if (detalhe.includes("excedeu o limite de 30 segundos") || detalhe.includes("demorou demais")) {
    return "A leitura demorou demais e foi cancelada. Tente uma imagem menor ou mais nítida.";
  }
  if (detalhe.includes("modelo")) return "Não foi possível carregar ou iniciar o modelo local. Tente novamente.";
  if (detalhe.includes("recursos locais") || detalhe.includes("origem do aplicativo") ||
      detalhe.includes("mecanismo de ocr") || detalhe.includes("webassembly") || detalhe.includes("wasm")) {
    return "Não foi possível iniciar o leitor local. Verifique os arquivos do OCR e tente novamente.";
  }
  if (detalhe.includes("já existe uma leitura")) return "Aguarde a leitura atual terminar ou cancele antes de iniciar outra.";
  if (detalhe.includes("pixels") || detalhe.includes("imagem")) {
    return "O navegador não conseguiu preparar a imagem para leitura. Escolha outro PNG ou JPEG.";
  }
  return "Não foi possível ler a imagem. Tente outro arquivo PNG ou JPEG.";
}

function linhaValida(linha, largura, altura) {
  const caixa = linha?.bbox;
  return typeof linha?.text === "string" && linha.text.trim() &&
    Number.isFinite(caixa?.left) && Number.isFinite(caixa?.top) &&
    Number.isFinite(caixa?.right) && Number.isFinite(caixa?.bottom) &&
    caixa.left >= 0 && caixa.top >= 0 && caixa.right <= largura &&
    caixa.bottom <= altura && caixa.right > caixa.left && caixa.bottom > caixa.top;
}

export default function EntradaImagemImportacao({
  desabilitado = false,
  onImagemAtiva,
  autorizarSubstituicao,
  gerarPrevia,
  emPrevia = false,
}) {
  const entrada = useRef(null);
  const imagem = useRef(null);
  const selecao = useRef(0);
  const desenho = useRef(0);
  const controle = useRef(null);
  const cancelamento = useRef(null);
  const leitura = useRef(null);
  const atual = useRef(true);
  const callbackAtivo = useRef(onImagemAtiva);
  const [arquivo, setArquivo] = useState(null);
  const [dimensoes, setDimensoes] = useState(null);
  const [texto, setTexto] = useState("");
  const [linhas, setLinhas] = useState([]);
  const [revisado, setRevisado] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [erro, setErro] = useState("");
  const [trecho, setTrecho] = useState(null);
  const [ampliada, setAmpliada] = useState(false);

  useEffect(() => {
    callbackAtivo.current = onImagemAtiva;
  }, [onImagemAtiva]);

  useEffect(() => {
    atual.current = true;
    const canvas = imagem.current;
    const encerrar = () => controle.current?.abort();
    window.addEventListener("pagehide", encerrar);
    return () => {
      atual.current = false;
      selecao.current += 1;
      controle.current?.abort();
      window.removeEventListener("pagehide", encerrar);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      callbackAtivo.current?.(false);
    };
  }, []);

  function invalidarLeitura() {
    selecao.current += 1;
    controle.current?.abort();
    controle.current = null;
    if (atual.current) {
      setLendo(false);
      setProgresso("");
    }
    return selecao.current;
  }

  async function selecionar(evento) {
    const escolhida = evento.target.files?.[0];
    evento.target.value = "";
    if (!escolhida) return;
    const id = invalidarLeitura();
    setErro("");
    setTrecho(null);

    try {
      const selecaoAtual = new AbortController();
      controle.current = selecaoAtual;
      let bitmap;
      let dimensoesImagem;
      try {
        bitmap = await abrirImagemOcr(escolhida, { signal: selecaoAtual.signal });
        if (!atual.current || selecao.current !== id) return;
        const largura = bitmap.width;
        const altura = bitmap.height;
        dimensoesImagem = { width: largura, height: altura };
        const canvas = imagem.current;
        if (!canvas || !largura || !altura) throw new Error("Não foi possível abrir a imagem.");
        const contexto = canvas.getContext("2d", { alpha: false });
        if (!contexto) throw new Error("O navegador não conseguiu preparar a imagem.");
        if (arquivo && !(await autorizarSubstituicao?.())) {
          if (atual.current && selecao.current === id) setErro("A imagem atual foi mantida.");
          return;
        }
        if (!atual.current || selecao.current !== id) return;
        canvas.width = largura;
        canvas.height = altura;
        contexto.drawImage(bitmap, 0, 0);
      } finally {
        bitmap?.close();
        if (controle.current === selecaoAtual) controle.current = null;
      }

      if (!atual.current || selecao.current !== id) return;
      setArquivo(escolhida);
      setDimensoes(dimensoesImagem);
      setTexto("");
      setLinhas([]);
      setRevisado(false);
      setTrecho(null);
      setAmpliada(false);
      setErro("");
      callbackAtivo.current?.(true);
    } catch (falha) {
      if (atual.current && selecao.current === id) {
        setErro(mensagemErro(falha));
        entrada.current?.focus();
      }
    }
  }

  async function reconhecer() {
    if (!arquivo || desabilitado || lendo || emPrevia) return;
    if (texto.trim() && !window.confirm("Substituir a transcrição atual se a nova leitura encontrar texto?")) return;
    const id = invalidarLeitura();
    const controleAtual = new AbortController();
    controle.current = controleAtual;
    setLendo(true);
    setErro("");
    setProgresso("Preparando o leitor local…");
    requestAnimationFrame(() => cancelamento.current?.focus());
    try {
      const { lerImagemOcr } = await import("../../utils/importacao/lerImagemOcr.js");
      if (!atual.current || selecao.current !== id || controleAtual.signal.aborted) return;
      const resultado = await lerImagemOcr(arquivo, {
        signal: controleAtual.signal,
        onProgress: descricao => {
          if (atual.current && selecao.current === id) setProgresso(descricao || "Lendo o texto da imagem…");
        },
      });
      if (!atual.current || selecao.current !== id || controleAtual.signal.aborted) return;
      if (typeof resultado?.text !== "string") throw new Error("OCR_WASM_INDISPONIVEL");
      if (!resultado.text.trim()) {
        setErro("Não foi encontrado texto legível. Confira a imagem ou selecione outra.");
        return;
      }
      setTexto(resultado.text);
      setLinhas(Array.isArray(resultado.lines) ? resultado.lines : []);
      setRevisado(false);
      setTrecho(null);
      void desenharImagem(id);
    } catch (falha) {
      if (atual.current && selecao.current === id && !controleAtual.signal.aborted) {
        setErro(mensagemErro(falha));
      }
    } finally {
      if (controle.current === controleAtual) {
        controle.current = null;
        if (atual.current && selecao.current === id) {
          setLendo(false);
          setProgresso("");
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) leitura.current?.focus();
          });
        }
      }
    }
  }

  function cancelar() {
    if (!lendo) return;
    invalidarLeitura();
    setErro("Leitura cancelada.");
    requestAnimationFrame(() => leitura.current?.focus());
  }

  async function enviarPrevia() {
    if (!revisado || !texto.trim() || lendo || desabilitado || emPrevia) return;
    setErro("");
    try {
      const falha = await gerarPrevia?.(texto);
      if (falha) setErro(typeof falha === "string" ? falha : "Não foi possível preparar a prévia. Revise o texto e tente novamente.");
    } catch (falha) {
      setErro(mensagemErro(falha));
    }
  }

  async function removerImagem() {
    if (!arquivo || !(await autorizarSubstituicao?.())) return;
    invalidarLeitura();
    const canvas = imagem.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    setArquivo(null);
    setDimensoes(null);
    setTexto("");
    setLinhas([]);
    setRevisado(false);
    setTrecho(null);
    setAmpliada(false);
    setProgresso("");
    setErro("");
    callbackAtivo.current?.(false);
    requestAnimationFrame(() => entrada.current?.focus());
  }

  async function desenharImagem(id, linha = null) {
    const idDesenho = ++desenho.current;
    const arquivoAtual = arquivo;
    const canvas = imagem.current;
    if (!arquivoAtual || !canvas) return;
    let bitmap;
    try {
      bitmap = await createImageBitmap(arquivoAtual);
      if (!atual.current || selecao.current !== id || desenho.current !== idDesenho || !canvas.isConnected) return;
      const contexto = canvas.getContext("2d", { alpha: false });
      contexto.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (linha) {
        const caixa = linha.bbox;
        contexto.strokeStyle = "#b42318";
        contexto.lineWidth = Math.max(3, Math.round(canvas.width / 300));
        contexto.strokeRect(caixa.left, caixa.top, caixa.right - caixa.left, caixa.bottom - caixa.top);
      }
    } catch {
      return;
    } finally {
      bitmap?.close();
    }
  }

  function selecionarTrecho(indice) {
    const linha = linhas[indice];
    if (!linhaValida(linha, dimensoes?.width, dimensoes?.height)) return;
    setTrecho(indice);
    const id = selecao.current;
    void desenharImagem(id, linha);
  }

  const caixasValidas = linhas
    .map((linha, indice) => ({ ...linha, indice }))
    .filter(linha => linhaValida(linha, dimensoes?.width, dimensoes?.height));

  return (
    <section className="importacao-imagem" aria-labelledby="importacao-imagem-titulo">
      <div className="importacao-imagem-cabecalho">
        <div>
          <h2 id="importacao-imagem-titulo">Ler imagem impressa</h2>
          <p>PNG ou JPEG de prints, listas e fichas impressas. A imagem é processada neste navegador.</p>
        </div>
      </div>
      {!arquivo && <label className="importacao-imagem-arquivo">
        <span>Imagem impressa</span>
        <input ref={entrada} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          aria-describedby="importacao-imagem-ajuda"
          onChange={selecionar} disabled={desabilitado || lendo || emPrevia} />
        <small id="importacao-imagem-ajuda">PNG ou JPEG, até 10 MiB e 8 milhões de pixels.</small>
      </label>}
      <div className="importacao-imagem-conteudo">
        <figure className="importacao-imagem-original" hidden={!arquivo}>
          <figcaption>Imagem original · {arquivo?.name}</figcaption>
          <div id="importacao-imagem-area" className={ampliada ? "importacao-imagem-ampliada" : undefined}
            role={ampliada ? "region" : undefined} aria-label={ampliada ? "Imagem ampliada com rolagem" : undefined}
            tabIndex={ampliada ? 0 : undefined}>
            <canvas ref={imagem} role="img" aria-label={arquivo ? "Imagem original: " + arquivo.name : "Prévia da imagem"} />
          </div>
          {arquivo && <Button type="button" className="button-secondary" aria-controls="importacao-imagem-area"
            aria-expanded={ampliada} onClick={() => setAmpliada(valor => !valor)}>
            {ampliada ? "Ajustar imagem ao painel" : "Ampliar imagem"}
          </Button>}
          {!emPrevia && arquivo && <label className="importacao-imagem-arquivo">
            <span>Selecionar outra imagem</span>
            <input ref={entrada} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              onChange={selecionar} disabled={desabilitado || lendo} />
          </label>}
          {!emPrevia && arquivo && <Button type="button" className="button-secondary"
            disabled={desabilitado || lendo} onClick={removerImagem}>Remover imagem</Button>}
        </figure>
        <div className="importacao-imagem-transcricao" hidden={!arquivo}>
          <label htmlFor="importacao-imagem-texto">{emPrevia ? "Transcrição corrigida" : "Texto extraído e editável"}</label>
          <textarea id="importacao-imagem-texto" rows={12} value={texto}
            readOnly={emPrevia || lendo} aria-describedby={emPrevia ? undefined : "importacao-imagem-revisao"}
            onChange={evento => { setTexto(evento.target.value); setRevisado(false); setErro(""); }} />
          {caixasValidas.length > 0 && <details className="importacao-imagem-trechos">
            <summary>Localizar trecho na imagem ({caixasValidas.length})</summary>
            <ul>
              {caixasValidas.map(linha => <li key={linha.indice}>
                <button type="button" aria-pressed={trecho === linha.indice}
                  onClick={() => selecionarTrecho(linha.indice)}>
                  Linha {linha.indice + 1}: {linha.text.trim()}
                </button>
              </li>)}
            </ul>
          </details>}
          {!emPrevia && <label className="importacao-imagem-revisao" id="importacao-imagem-revisao">
            <input type="checkbox" checked={revisado} disabled={!texto.trim() || lendo || desabilitado}
              onChange={evento => setRevisado(evento.target.checked)} />
            <span>Revisei a transcrição, os brincos e a correspondência de cada linha com a imagem.</span>
          </label>}
          {!emPrevia && <div className="importacao-imagem-acoes">
            {lendo ? <>
              <span role="status">{progresso || "Lendo a imagem…"}</span>
              <Button ref={cancelamento} type="button" className="button-secondary" onClick={cancelar}>Cancelar OCR</Button>
            </> : <>
              <Button ref={leitura} type="button" className="button-secondary" onClick={reconhecer} disabled={desabilitado}>
                {texto ? "Ler imagem novamente" : "Ler imagem"}
              </Button>
              <Button type="button" onClick={enviarPrevia} disabled={!revisado || !texto.trim() || desabilitado}>
                Gerar prévia do texto corrigido
              </Button>
            </>}
          </div>}
        </div>
      </div>
      {erro && <p className="importacao-imagem-erro" role="alert">{erro}</p>}
    </section>
  );
}
