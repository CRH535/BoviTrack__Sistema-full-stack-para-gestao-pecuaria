import { defineConfig, devices } from "@playwright/test";

const origin = "http://127.0.0.1:5176";

export default defineConfig({
  testMatch: "transicoes.spec.js",
  testDir: "./tests/transicoes",
  use: { baseURL: origin },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "celular", use: { ...devices["Pixel 7"], reducedMotion: "reduce" } },
  ],
  webServer: {
    command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5176 --strictPort",
    url: origin,
    env: {
      VITE_SUPABASE_URL: "https://auth.bovitrack.test",
      VITE_SUPABASE_PUBLISHABLE_KEY: "chave-publicavel-de-teste",
      VITE_API_URL: "https://api.bovitrack.test",
    },
  },
});
