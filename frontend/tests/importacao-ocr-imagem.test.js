import test from "node:test";
import assert from "node:assert/strict";
import { LIMITE_OCR, validarImagemOcr } from "../src/utils/importacao/ocrImagem.js";

function png(width, height, type = "image/png") {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set([73, 72, 68, 82], 12);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return new File([bytes], "amostra.png", { type });
}

function jpeg(width, height) {
  return new File([new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 0xff, width >> 8, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01,
    0x03, 0x11, 0x01, 0xff, 0xd9,
  ])], "amostra.jpg", { type: "image/jpeg" });
}

test("confere assinatura e dimensões PNG antes de decodificar", async () => {
  let decodificacoes = 0;
  let bitmapFechado = 0;
  const anterior = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => {
    decodificacoes += 1;
    return { width: 640, height: 480, close() { bitmapFechado += 1; } };
  };
  try {
    assert.deepEqual(await validarImagemOcr(png(640, 480)), { width: 640, height: 480 });
    assert.equal(decodificacoes, 1);
    assert.equal(bitmapFechado, 1);
  } finally {
    globalThis.createImageBitmap = anterior;
  }
});

test("rejeita conteúdo que não corresponde ao MIME", async () => {
  await assert.rejects(validarImagemOcr(new File(["texto"], "imagem.png", { type: "image/png" })),
    /não corresponde/);
});

test("rejeita tipo incompatível e arquivo acima de 10 MiB", async () => {
  await assert.rejects(validarImagemOcr(new File(["x"], "imagem.svg", { type: "image/svg+xml" })),
    /somente imagens PNG ou JPEG/);
  await assert.rejects(validarImagemOcr(new Blob([new Uint8Array(LIMITE_OCR.bytes + 1)],
    { type: "image/png" })), /até 10 MiB/);
});

test("rejeita imagem com dimensões fora dos limites antes de decodificar", async () => {
  const anterior = globalThis.createImageBitmap;
  globalThis.createImageBitmap = () => { throw new Error("não deveria decodificar"); };
  try {
    await assert.rejects(validarImagemOcr(png(8193, 1)), /limite de 8 milhões/);
    await assert.rejects(validarImagemOcr(png(4001, 2000)), /limite de 8 milhões/);
  } finally {
    globalThis.createImageBitmap = anterior;
  }
});

test("lê dimensões JPEG e confere o bitmap após orientação do navegador", async () => {
  const anterior = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => ({ width: 640, height: 480, close() {} });
  try {
    assert.deepEqual(await validarImagemOcr(jpeg(640, 480)), { width: 640, height: 480 });
  } finally {
    globalThis.createImageBitmap = anterior;
  }
});

test("aceita cabeçalho JPEG após metadados extensos dentro do limite de bytes", async () => {
  const metadados = new Uint8Array(70_000);
  metadados.set([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]);
  new DataView(metadados.buffer).setUint16(6, 65_534);
  metadados.set([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01], 65_540);
  const anterior = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => ({ width: 640, height: 480, close() {} });
  try {
    assert.deepEqual(await validarImagemOcr(new File([metadados], "metadados.jpg",
      { type: "image/jpeg" })), { width: 640, height: 480 });
  } finally {
    globalThis.createImageBitmap = anterior;
  }
});

test("rejeita JPEG cujo tamanho declarado não cabe no arquivo", async () => {
  await assert.rejects(validarImagemOcr(new File([new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01,
  ])], "quebrado.jpg", { type: "image/jpeg" })), /dimensões/);
});
