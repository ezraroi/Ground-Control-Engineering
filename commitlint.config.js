// commitlint.config.js
// Enforce Conventional Commits across the Ground Control monorepo

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      1,
      'always',
      ['api', 'web', 'shared', 'ci', 'deps', 'docs'],
    ],
    'subject-case': [0],
    'header-max-length': [2, 'always', 100],
  },
};
