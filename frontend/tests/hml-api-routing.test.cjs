const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { criarEntradaApi } = require('../homologacao-origem-unica/guarda-v3.cjs');
const express = require('../../backend/node_modules/express');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));

function montarEntrada() {
  const middlewares = [];
  const app = {
    disable() {},
    use(...args) { middlewares.push(args); },
  };
  const express = () => app;
  const api = () => {};
  criarEntradaApi(express, api);
  return middlewares;
}

function encaminhar(url) {
  const middlewares = montarEntrada();
  const [roteador] = middlewares[0];
  const req = { url };
  let passou = false;
  const res = { status: () => ({ json: () => {} }) };
  roteador(req, res, () => { passou = true; });
  return { req, passou, api: middlewares[1] };
}

test('a guarda encaminha a rota aninhada sem alterar caminho ou query', () => {
  const resultado = encaminhar('/api/health/ready?source=fixture&source=second');

  assert.equal(resultado.passou, true);
  assert.equal(resultado.req.url, '/api/health/ready?source=fixture&source=second');
  assert.equal(resultado.api[0], '/api');
});

test('POST e PUT preservam método, corpo e query sem aceitar mutação do caminho por query', async () => {
  const api = express.Router();
  api.use(express.text({ type: '*/*' }));
  api.use((req, res) => res.json({ method: req.method, path: req.path, query: req.query, body: req.body }));
  const app = criarEntradaApi(express, api);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();

  try {
    for (const method of ['POST', 'PUT']) {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/importacao/preview?__hml_api_path=admin&trace=one&trace=two`, {
        method,
        headers: { 'content-type': 'text/plain' },
        body: 'fixture-body',
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        method,
        path: '/importacao/preview',
        query: { __hml_api_path: 'admin', trace: ['one', 'two'] },
        body: 'fixture-body',
      });
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('a guarda continua recusando URLs fora de /api', () => {
  const resultado = encaminhar('/dashboard');

  assert.equal(resultado.passou, false);
});

test('rewrite da API precede o fallback SPA e assets ficam excluídos do fallback', () => {
  const [api] = config.routes;
  const [spa] = config.rewrites;

  assert.equal(api.src, '^/(api(?:/.*)?)$');
  assert.equal(api.dest, '/api/index');
  assert.deepEqual(api.transforms, [{ type: 'request.path', op: 'set', args: '/$1' }]);
  const match = new RegExp(api.src).exec('/api/health/ready');
  assert.equal(`/${match[1]}`, '/api/health/ready');
  const fallback = new RegExp(`^${spa.source}$`);
  assert.equal(fallback.test('/login'), true);
  assert.equal(fallback.test('/api/health/ready'), false);
  assert.equal(fallback.test('/assets/missing.js'), false);
});
