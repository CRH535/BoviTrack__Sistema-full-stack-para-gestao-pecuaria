import { abrirImagemOcr, LIMITE_OCR } from "./ocrImagem.js";

const LIMITE_TEMPO_MS = 30_000;
const URL_MODELO = "ocr/importacao-73/por.traineddata";
const URL_WORKER = "ocr/importacao-73/ocr-worker.mjs";
let ocupada = false;

function erroAborto(signal) {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException("Leitura de OCR cancelada.", "AbortError");
}

function validarResposta(resultado) {
  if (!resultado || typeof resultado.text !== "string" ||
      !Array.isArray(resultado.lines) ||
      !Number.isSafeInteger(resultado.wasmBytes) || resultado.wasmBytes < 1) {
    throw new Error("O mecanismo de OCR retornou uma resposta inválida.");
  }
  for (const line of resultado.lines) {
    if (typeof line.text !== "string" || !Number.isFinite(line.confidence) ||
        !line.bbox || !["left", "top", "right", "bottom"].every(key => Number.isFinite(line.bbox[key]))) {
      throw new Error("O mecanismo de OCR retornou caixas de texto inválidas.");
    }
  }
  return resultado;
}

export async function lerImagemOcr(file, { signal, onProgress = () => {} } = {}) {
  if (ocupada) throw new Error("Já existe uma leitura de OCR em andamento.");
  if (signal?.aborted) throw erroAborto(signal);
  ocupada = true;

  let bitmap;
  let worker;
  let buffer;
  let timeout;
  let rejectParada;
  const parada = new Promise((_, reject) => { rejectParada = reject; });
  void parada.catch(() => {});
  const controlador = new AbortController();
  const abortar = () => {
    if (controlador.signal.aborted) return;
    controlador.abort(erroAborto(signal));
    rejectParada(controlador.signal.reason);
  };
  const aoAbortarInterno = () => rejectParada(controlador.signal.reason);
  controlador.signal.addEventListener("abort", aoAbortarInterno, { once: true });
  signal?.addEventListener("abort", abortar, { once: true });
  timeout = setTimeout(() => {
    const erro = new Error("A leitura excedeu o limite de 30 segundos.");
    controlador.abort(erro);
    rejectParada(erro);
  }, LIMITE_TEMPO_MS);

  const trabalho = (async () => {
    onProgress("Validando a imagem…");
    bitmap = await abrirImagemOcr(file, { signal: controlador.signal });
    if (controlador.signal.aborted) throw controlador.signal.reason;
    const dimensoes = { width: bitmap.width, height: bitmap.height };
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const contexto = canvas.getContext("2d", { willReadFrequently: true });
    if (!contexto) throw new Error("O navegador não conseguiu preparar os pixels da imagem.");
    contexto.fillStyle = "#fff";
    contexto.fillRect(0, 0, bitmap.width, bitmap.height);
    contexto.drawImage(bitmap, 0, 0);
    bitmap.close();
    bitmap = null;
    const pixels = contexto.getImageData(0, 0, dimensoes.width, dimensoes.height);
    buffer = pixels.data.buffer;
    canvas.width = 0;
    canvas.height = 0;
    onProgress("Carregando o OCR local…");

    const base = new URL(import.meta.env.BASE_URL, location.origin);
    const workerURL = new URL(URL_WORKER, base);
    const modelURL = new URL(URL_MODELO, base);
    if (workerURL.origin !== location.origin || modelURL.origin !== location.origin) {
      throw new Error("Os recursos de OCR precisam estar na origem do aplicativo.");
    }
    if (controlador.signal.aborted) throw controlador.signal.reason;
    worker = new Worker(workerURL, { type: "module", name: "bovitrack-ocr" });
    const resposta = new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data?.tipo === "progresso") {
          onProgress(data.mensagem);
          return;
        }
        if (data?.tipo === "resultado") resolve(data.resultado);
        else if (data?.tipo === "erro") reject(new Error(data.mensagem || "O OCR local não conseguiu ler a imagem."));
        else reject(new Error("O mecanismo de OCR retornou uma resposta inválida."));
      };
      worker.onerror = () => reject(new Error("Não foi possível iniciar o mecanismo de OCR local."));
      worker.onmessageerror = () => reject(new Error("A resposta do OCR local não pôde ser lida."));
    });
    worker.postMessage({ tipo: "reconhecer", modelURL: modelURL.href,
      width: dimensoes.width, height: dimensoes.height, rgba: buffer }, [buffer]);
    buffer = null;
    return validarResposta(await resposta);
  })();

  try {
    return await Promise.race([trabalho, parada]);
  } catch (error) {
    if (signal?.aborted) throw erroAborto(signal);
    if (controlador.signal.aborted) throw controlador.signal.reason;
    if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
      throw new Error("Não foi possível carregar os recursos locais do OCR.", { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortar);
    controlador.signal.removeEventListener("abort", aoAbortarInterno);
    worker?.terminate();
    bitmap?.close();
    buffer = null;
    ocupada = false;
  }
}

export { LIMITE_OCR };
