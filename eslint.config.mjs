import baseline from '@eslint/js';
import globals from 'globals';

export default [
  baseline.configs.recommended,
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: globals.node, ecmaVersion: 2023 },
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
  },
  {
    files: ['src/client/**/*.mjs', 'src/desktop/transport.mjs', 'src/desktop/probe.mjs'],
    languageOptions: { globals: globals.browser },
  },
];
