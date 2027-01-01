# Núcleo OCR da Etapa 7.3

| Componente | Origem | Termos e avisos |
| --- | --- | --- |
| Tesseract 5.5.6 | [Revisão oficial](https://github.com/tesseract-ocr/tesseract/tree/fd17c671c51d6f752f5497345b8cd789297042a6) | [Apache-2.0](Tesseract.txt) |
| Leptonica | [Revisão upstream](https://github.com/DanBloomberg/leptonica/tree/c493a776e6bc6cfb1d8d15152a0b74f3d15b33fd) | [BSD de duas cláusulas](Leptonica.txt) |
| Modelo `por.traineddata` | [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast/tree/88169441a5a6de8aa40939d709b3db1ab4270774) | [Apache-2.0](tessdata_fast.txt) |
| Emscripten 7.0.5 | [SDK Emscripten](https://github.com/emscripten-core/emsdk) | [Emscripten](Emscripten.txt), [musl](musl.txt), [dlmalloc](dlmalloc-aviso.txt) |
| Runtime C++ e LLVM | Distribuição do SDK Emscripten | [libc++](libcxx.txt), [libc++abi](libcxxabi.txt), [compiler-rt](compiler-rt.txt) |

O núcleo usa a configuração da Etapa 7.3 com codecs externos desabilitados. O adaptador converte pixels RGBA para reconhecimento de texto impresso. Os arquivos gerados `ocr-core.mjs` e `ocr-core.wasm` e o modelo foram copiados das entradas verificadas, byte a byte. `ocr-worker.mjs` é o adaptador do piloto no navegador.
