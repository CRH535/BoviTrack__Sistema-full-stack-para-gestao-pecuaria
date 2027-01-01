import criarCore from "./ocr-core.mjs";

const TAMANHO_MODELO = 1_982_756;
const HASH_MODELO = "c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb";
const LIMITE_PIXELS = 8_000_000;

async function baixarModelo(url) {
  const resposta = await fetch(url, { redirect: "error" });
  if (!resposta.ok) throw new Error("Não foi possível carregar o modelo português do OCR.");
  const declarado = Number(resposta.headers.get("content-length"));
  if (declarado && declarado !== TAMANHO_MODELO) {
    throw new Error("O tamanho do modelo português local é inválido.");
  }
  if (!resposta.body) throw new Error("A resposta do modelo português está vazia.");
  const leitor = resposta.body.getReader();
  const partes = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > TAMANHO_MODELO) {
        await leitor.cancel();
        throw new Error("O modelo português excedeu o limite esperado.");
      }
      partes.push(value);
    }
  } finally {
    leitor.releaseLock();
  }
  if (total !== TAMANHO_MODELO) throw new Error("O tamanho do modelo português local é inválido.");
  const dados = new Uint8Array(total);
  let cursor = 0;
  for (const parte of partes) {
    dados.set(parte, cursor);
    cursor += parte.byteLength;
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", dados));
  const hash = [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
  if (hash !== HASH_MODELO) throw new Error("A integridade do modelo português local não confere.");
  return dados;
}

self.onmessage = async ({ data }) => {
  if (data?.tipo !== "reconhecer") return;
  let core;
  let modelo;
  let posicaoModelo;
  let posicaoPixels;
  let inicializado = false;
  try {
    const url = new URL(data.modelURL);
    if (url.origin !== self.location.origin) throw new Error("O modelo precisa ser carregado da origem do aplicativo.");
    if (!Number.isSafeInteger(data.width) || !Number.isSafeInteger(data.height) ||
        data.width < 1 || data.height < 1 || data.width > 8192 || data.height > 8192 ||
        data.width * data.height > LIMITE_PIXELS ||
        !(data.rgba instanceof ArrayBuffer) || data.rgba.byteLength !== data.width * data.height * 4) {
      throw new Error("Os pixels recebidos pelo OCR estão inválidos.");
    }

    self.postMessage({ tipo: "progresso", mensagem: "Carregando o modelo português…" });
    modelo = await baixarModelo(url);
    self.postMessage({ tipo: "progresso", mensagem: "Carregando o mecanismo WebAssembly…" });
    try {
      core = await criarCore();
    } catch {
      throw new Error("Não foi possível carregar o mecanismo WebAssembly do OCR local.");
    }
    posicaoModelo = core._malloc(modelo.byteLength);
    if (!posicaoModelo) throw new Error("Não há memória suficiente para carregar o modelo português.");
    core.HEAPU8.set(modelo, posicaoModelo);
    if (core._ocr_init(posicaoModelo, modelo.byteLength) !== 0) {
      throw new Error("Não foi possível inicializar o modelo português do OCR.");
    }
    inicializado = true;
    posicaoPixels = core._malloc(data.rgba.byteLength);
    if (!posicaoPixels) throw new Error("Não há memória suficiente para preparar a imagem.");
    core.HEAPU8.set(new Uint8Array(data.rgba), posicaoPixels);
    self.postMessage({ tipo: "progresso", mensagem: "Lendo o texto impresso…" });
    const endereco = core._ocr_read_rgba(posicaoPixels, data.width, data.height);
    if (!endereco) throw new Error("O mecanismo local não conseguiu ler a imagem.");
    const reconhecido = JSON.parse(core.UTF8ToString(endereco));
    self.postMessage({ tipo: "resultado", resultado: {
      text: reconhecido.text,
      lines: reconhecido.lines,
      wasmBytes: core.HEAPU8.buffer.byteLength,
    } });
  } catch (error) {
    self.postMessage({ tipo: "erro", mensagem: error instanceof Error
      ? error.message : "Ocorreu um erro ao executar o OCR local." });
  } finally {
    if (core) {
      if (inicializado) core._ocr_destroy();
      if (posicaoPixels) core._free(posicaoPixels);
      if (posicaoModelo) core._free(posicaoModelo);
    }
    modelo = null;
    data.rgba = null;
  }
};
