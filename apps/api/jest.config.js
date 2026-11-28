/** Testes da API: `pnpm nx test api` (ou `npx jest -c apps/api/jest.config.js`). */
module.exports = {
  displayName: 'api',
  testEnvironment: 'node',
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
};
