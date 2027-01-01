import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

const cssLineCountProcessor = {
  preprocess(text) {
    // Preserve line breaks and UTF-16 positions while exposing CSS line counts to max-lines.
    return [text.replace(/[^\r\n\u2028\u2029]/g, ' ')]
  },
  postprocess(messageLists) {
    return messageLists.flat()
  },
}

export default defineConfig([
  globalIgnores(['dist', 'test-results', 'playwright-report']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    rules: {
      'max-lines': ['warn', { max: 500 }],
    },
  },
  {
    files: ['src/**/*.css'],
    processor: cssLineCountProcessor,
    rules: {
      'max-lines': ['warn', { max: 500 }],
    },
  },
  {
    files: ['tests/**/*.js', 'playwright*.config.js'],
    languageOptions: { globals: globals.node },
  },
])
