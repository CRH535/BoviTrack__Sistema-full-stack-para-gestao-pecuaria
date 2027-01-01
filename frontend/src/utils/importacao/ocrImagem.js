export const LIMITE_OCR = Object.freeze({
  bytes: 10 * 1024 * 1024,
  pixels: 8_000_000,
  lado: 8192,
});

const MIMES = new Set(["image/png", "image/jpeg"]);
const ler32 = (bytes, inicio) => (
  bytes[inicio] * 0x1000000 + (bytes[inicio + 1] << 16) +
  (bytes[inicio + 2] << 8) + bytes[inicio + 3]
);

function dimensoesJpeg(bytes) {
  let cursor = 2;
  while (cursor + 3 < bytes.length) {
    if (bytes[cursor] !== 0xff) {
      cursor += 1;
      continue;
    }
    while (cursor < bytes.length && bytes[cursor] === 0xff) cursor += 1;
    const marcador = bytes[cursor++];
    if (marcador === 0xd8 || marcador === 0xd9 || marcador === 0x01 ||
        (marcador >= 0xd0 && marcador <= 0xd7)) continue;
    if (cursor + 1 >= bytes.length) break;
    const comprimento = (bytes[cursor] << 8) | bytes[cursor + 1];
    if (comprimento < 2 || cursor + comprimento > bytes.length) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
      0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marcador)) {
      if (comprimento < 7) break;
      return { width: (bytes[cursor + 5] << 8) | bytes[cursor + 6],
        height: (bytes[cursor + 3] << 8) | bytes[cursor + 4] };
    }
    cursor += comprimento;
  }
  return null;
}

function dimensoesDeclaradas(bytes, mime) {
  if (mime === "image/png") {
    if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
    return { width: ler32(bytes, 16), height: ler32(bytes, 20) };
  }
  return dimensoesJpeg(bytes);
}

function validarDimensoes(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width > LIMITE_OCR.lado || height > LIMITE_OCR.lado ||
      width * height > LIMITE_OCR.pixels) {
    throw new Error("A imagem excede o limite de 8 milhões de pixels ou 8192 pixels por lado.");
  }
}

export async function abrirImagemOcr(file, { signal } = {}) {
  if (!(file instanceof Blob)) throw new Error("Selecione um arquivo de imagem válido.");
  if (!MIMES.has(file.type)) throw new Error("O OCR aceita somente imagens PNG ou JPEG.");
  if (file.size < 1) throw new Error("Não foi possível abrir a imagem. O arquivo está vazio.");
  if (file.size > LIMITE_OCR.bytes) {
    throw new Error("A imagem deve ter até 10 MiB.");
  }

  const conteudo = new Uint8Array(await file.arrayBuffer());
  if (signal?.aborted) throw signal.reason ?? new DOMException("Leitura cancelada.", "AbortError");
  const cabecalho = conteudo;
  const png = cabecalho.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((byte, indice) => cabecalho[indice] === byte);
  const jpeg = cabecalho.length >= 3 && cabecalho[0] === 0xff &&
    cabecalho[1] === 0xd8 && cabecalho[2] === 0xff;
  if ((file.type === "image/png" && !png) || (file.type === "image/jpeg" && !jpeg)) {
    throw new Error("O conteúdo do arquivo não corresponde ao tipo PNG ou JPEG selecionado.");
  }

  const declarado = dimensoesDeclaradas(cabecalho, file.type);
  if (!declarado) throw new Error("Não foi possível ler as dimensões da imagem.");
  validarDimensoes(declarado.width, declarado.height);

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    if (signal?.aborted) throw signal.reason ?? new DOMException("Leitura cancelada.", "AbortError");
    validarDimensoes(bitmap.width, bitmap.height);
    const validado = bitmap;
    bitmap = null;
    return validado;
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? new DOMException("Leitura cancelada.", "AbortError");
    if (error instanceof Error && /limite de 8 milhões/.test(error.message)) throw error;
    throw new Error("Não foi possível abrir a imagem. Escolha um PNG ou JPEG íntegro.", { cause: error });
  } finally {
    bitmap?.close();
  }
}

export async function validarImagemOcr(file, options) {
  const bitmap = await abrirImagemOcr(file, options);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}
