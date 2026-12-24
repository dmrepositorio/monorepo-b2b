// Regras de código do AGENTS.md, as mesmas do Aponta. Só elas ficam ligadas.
// O CI não exige zero: cada achado antigo tem um teto em scripts/ci/regras-teto.json, que só cai.
import parser from '@typescript-eslint/parser';

const semRegra = { meta: {}, create: () => ({}) };
// Comentários eslint-disable antigos citam regras de plugins que não carregamos; sem a definição,
// o próprio ESLint reprova o comentário.
const vazio = (...nomes) => ({ rules: Object.fromEntries(nomes.map((n) => [n, semRegra])) });
const contagem = { skipBlankLines: true, skipComments: true };

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next*/**',
      '**/testing/**',
      '**/test/**',
      '**/*.d.ts',
      '**/*.{spec,test}.{ts,tsx}',
    ],
  },
  {
    files: ['apps/*/src/**/*.{ts,tsx}'],
    languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: {
      '@typescript-eslint': vazio('no-explicit-any', 'no-unused-vars', 'no-require-imports'),
      'react-hooks': vazio('exhaustive-deps', 'rules-of-hooks'),
      '@next/next': vazio('no-img-element'),
      'jsx-a11y': vazio('alt-text'),
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      'max-lines': ['warn', { max: 500, ...contagem }],
      'max-lines-per-function': ['warn', { max: 150, ...contagem }],
      complexity: ['warn', 20],
      'id-denylist': ['warn', 'data', 'handler', 'manager', 'utils', 'helper'],
    },
  },
];
