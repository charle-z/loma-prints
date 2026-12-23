const name = process.env.SUITE
if (!['api', 'web', 'integration'].includes(name)) throw Error('Use pnpm test')
module.exports = {
  testEnvironment: name === 'web' ? 'jsdom' : 'node',
  moduleNameMapper: { '\\.webp\\?inline$': '<rootDir>/tests/image.cjs' },
  testMatch:
    name === 'integration'
      ? ['**/tests/api/*.integration.ts']
      : ['**/tests/' + name + '/*.test.ts?(x)'],
  transform: { '^.+\\.tsx?$': 'ts-jest' },
  collectCoverageFrom: [name + '/**/*.{ts,tsx}', 'shared/*.ts'],
  coverageDirectory: 'coverage/' + name,
  coverageThreshold: { global: { branches: 81, functions: 81, lines: 81, statements: 81 } },
}
