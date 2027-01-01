import importPlugin from 'eslint-plugin-import'
import tseslint from 'typescript-eslint'

/** 도시 재질 도우미만은 다른 기능도 쓸 수 있다(docs/web/design.md) */
const SHARED_FEATURE = 'city'
const features = ['city', 'engine', 'landmarks', 'look', 'night', 'online', 'props', 'sea', 'tour', 'traffic', 'ui', 'vegetation', 'zones']

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'public', '.vite-cache'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    plugins: { import: importPlugin },
    // 확장자를 알려 주지 않으면 './lib/x'를 찾지 못해 아래 계층 규칙이 조용히 통과한다
    settings: { 'import/resolver': { node: { extensions: ['.ts', '.js'] } } },
    rules: {
      'import/no-restricted-paths': [
        'error',
        {
          basePath: import.meta.dirname,
          zones: [
            { target: './src/shared', from: ['./src/features', './src/app'], message: 'shared는 기능과 app을 모른다.' },
            { target: './src/features', from: './src/app', message: '기능은 app을 모른다. 필요한 것은 app이 넘겨준다.' },
            ...features.map((f) => ({
              target: `./src/features/${f}`,
              from: features.filter((g) => g !== f && g !== SHARED_FEATURE).map((g) => `./src/features/${g}`),
              message: '기능끼리는 서로 import하지 않는다. CityContext나 app을 거친다.',
            })),
            { target: './src/app', from: './src/features/*/lib/**/*', message: '기능 밖에서는 그 기능의 index.ts만 import한다.' },
          ],
        },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  { files: ['**/*.mjs', '*.config.*'], rules: { '@typescript-eslint/no-unused-expressions': 'off' } },
)
