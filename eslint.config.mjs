import js from '@eslint/js'
import ts from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'
import a11y from 'eslint-plugin-jsx-a11y'
import security from 'eslint-plugin-security'
export default [
  { ignores: ['.local/**', 'coverage/**', 'dist/**', 'test-results/**', 'playwright-report/**'] },
  ...ts.config({
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...ts.configs.recommended],
    rules: { 'no-console': ['error', { allow: ['warn', 'info'] }], 'no-eval': 'error' },
  }),
  {
    files: ['web/*.tsx'],
    plugins: { 'react-hooks': hooks, 'jsx-a11y': a11y },
    rules: {
      ...a11y.flatConfigs.recommended.rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    ...security.configs.recommended,
    files: ['web/*.{ts,tsx}', 'api/*.ts', 'shared/*.ts'],
    rules: { ...security.configs.recommended.rules, 'security/detect-object-injection': 'off' },
  },
]
