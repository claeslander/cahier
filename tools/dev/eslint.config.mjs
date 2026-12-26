// ESLint for the page (src/cahier/web/js), the example plugins and the page tests. Run by tools/check.
import js from '@eslint/js';
import globals from 'globals';

const common = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: false }],  // a caught error is handled or rethrown, never dropped
  eqeqeq: ['error', 'smart'],
  'no-var': 'error',
  'prefer-const': 'error',
};

export default [
  { ignores: ['**/vendor/**', '**/node_modules/**'] },
  {
    files: ['src/cahier/web/js/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser, N: 'writable', katex: 'readonly' } },
    rules: common,
  },
  {
    files: ['plugins/**/*.js', 'examples/plugins/**/*.js', 'tests/plugins/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser, cahier: 'readonly' } },
    rules: common,
  },
  {
    files: ['tests/page/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser, N: 'readonly', test: 'readonly', assert: 'readonly', eq: 'readonly', wait: 'readonly', until: 'readonly', M: 'readonly' } },
    rules: common,
  },
];
