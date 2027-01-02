import { defineConfig, mergeConfig } from 'vite'
import baseConfig from '../vite.config.js'

export default defineConfig(mergeConfig(baseConfig, {
  envDir: false,
  envPrefix: [],
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify('/api'),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(process.env.SUPABASE_URL),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(process.env.SUPABASE_PUBLISHABLE_KEY),
    'import.meta.env.VITE_GOOGLE_AUTH_ENABLED': JSON.stringify('false'),
  },
}))
