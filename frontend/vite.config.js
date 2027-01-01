import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

const workerPath = '/ocr/importacao-73/ocr-worker.mjs'
const { headers } = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'))
const workerHeaders = headers.find(({ source }) => source === workerPath).headers

function politicaWorkerOcr(server) {
  server.middlewares.use((req, res, next) => {
    if (req.url?.split('?', 1)[0] === workerPath) {
      for (const { key, value } of workerHeaders) res.setHeader(key, value)
    }
    next()
  })
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'csp-worker-ocr',
    configureServer: politicaWorkerOcr,
    configurePreviewServer: politicaWorkerOcr,
  }],
})
