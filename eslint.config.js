import js from '@eslint/js';
import globals from 'globals';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'data/**', '.playwright-cli/**', '.aistudio/**'],
  },
  js.configs.recommended,
  {
    files: ['server.js', 'vite.config.js', 'eslint.config.js', 'server/**/*.js', 'shared/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
      },
    },
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'react/jsx-uses-vars': 'error',
      'react/jsx-no-undef': 'error',
      'react/react-in-jsx-scope': 'off',
      'react-hooks/rules-of-hooks': 'error',
    },
  },
  {
    files: ['src/**/*.test.js'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  // Architectural boundary: services and utils are pure lower layers.
  {
    files: ['src/services/**/*.js', 'src/utils/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@components/*',
                '@modules/*',
                '@pages/*',
                '@store/*',
                '@router/*',
                '**/components/**',
                '**/modules/**',
                '**/pages/**',
                '**/store/**',
                '**/router/**',
              ],
              message: '基础服务与工具层（services/utils）禁止依赖上层 UI、模块、页面、状态或路由。',
            },
          ],
        },
      ],
    },
  },
  // Architectural boundary: store and router stay decoupled from UI, modules, and pages.
  {
    files: ['src/store/**/*.{js,jsx}', 'src/router/**/*.{js,jsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@components/*',
                '@modules/*',
                '@pages/*',
                '**/components/**',
                '**/modules/**',
                '**/pages/**',
              ],
              message: '状态与路由层（store/router）禁止反向依赖组件、页面模块或页面层。',
            },
          ],
        },
      ],
    },
  },
  // Architectural boundary: shared components must stay independent from pages and feature modules.
  {
    files: ['src/components/**/*.{js,jsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@pages/*', '**/pages/**', '@modules/*', '**/modules/**'],
              message: '公共组件（src/components）禁止依赖具体页面或页面模块。',
            },
          ],
        },
      ],
    },
  },
  // Architectural boundary: page modules must never depend on pages or sibling page modules.
  {
    files: ['src/modules/**/*.{js,jsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@pages/*', '**/pages/**'],
              message: '页面模块（src/modules）禁止反向依赖页面层（src/pages）。',
            },
            {
              group: [
                '@modules/*',
                '**/modules/**',
                '../chart',
                '../chart/**',
                '../alerts',
                '../alerts/**',
                '../history',
                '../history/**',
                '../webhooks',
                '../webhooks/**',
                '../billing',
                '../billing/**',
              ],
              message: '页面模块之间禁止互相跨模块引入，请通过页面层或公共 store/router 协作。',
            },
          ],
        },
      ],
    },
  },
  // Architectural boundary: pages never import sibling pages directly and only consume module barrels.
  {
    files: ['src/pages/*Page.jsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['./*Page*', '@pages/*Page*', '**/pages/*Page*'],
              message: '页面之间禁止互相直接引用，请通过 RouterContext 路由跳转与传参。',
            },
            {
              group: ['@modules/*/*', '!@modules/*/index.js', '**/modules/*/*', '!**/modules/*/index.js'],
              message: '页面层只能通过页面模块的公共入口（index.js）引入，禁止直接引用内部文件。',
            },
          ],
        },
      ],
    },
  },
];
