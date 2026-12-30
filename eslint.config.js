import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results', 'public'] },
  ...tseslint.configs.strict,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // The engine must stay free of the UI, so that it can be tested and reused alone.
    files: ['src/engine/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['react*', '../ui/*', '../state/*'] }],
    },
  },
);
