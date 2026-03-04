// release.config.mjs
// Semantic-release configuration for Ground Control

/** @type {import('semantic-release').GlobalConfig} */
export default {
  branches: ['master'],
  tagFormat: 'v${version}',

  plugins: [
    // Determine version bump from commit messages
    [
      '@semantic-release/commit-analyzer',
      {
        preset: 'conventionalcommits',
        releaseRules: [
          { type: 'feat', release: 'minor' },
          { type: 'fix', release: 'patch' },
          { type: 'perf', release: 'patch' },
          { type: 'refactor', release: 'patch' },
          { breaking: true, release: 'major' },
        ],
      },
    ],

    // Generate structured release notes
    [
      '@semantic-release/release-notes-generator',
      {
        preset: 'conventionalcommits',
        presetConfig: {
          types: [
            { type: 'feat', section: 'Features' },
            { type: 'fix', section: 'Bug Fixes' },
            { type: 'perf', section: 'Performance' },
            { type: 'refactor', section: 'Refactoring' },
            { type: 'docs', section: 'Documentation', hidden: false },
            { type: 'chore', hidden: true },
          ],
        },
      },
    ],

    // Write CHANGELOG.md
    [
      '@semantic-release/changelog',
      { changelogFile: 'CHANGELOG.md' },
    ],

    // Bump package.json version (no npm publish — private monorepo)
    ['@semantic-release/npm', { npmPublish: false }],

    // Update deployment.yaml with new version before git commit
    [
      '@semantic-release/exec',
      {
        prepareCmd:
          'sed -i "s|ground-control-default:v[0-9]*\\.[0-9]*\\.[0-9]*|ground-control-default:v${nextRelease.version}|g" .af/deployments/ground-control-default/environments/production/euw1/deployment.yaml',
      },
    ],

    // Commit updated files back to the repo
    [
      '@semantic-release/git',
      {
        assets: [
          'CHANGELOG.md',
          'package.json',
          'package-lock.json',
          '.af/deployments/ground-control-default/environments/production/euw1/deployment.yaml',
        ],
        message:
          'chore(release): v${nextRelease.version}\n\n${nextRelease.notes}',
      },
    ],

    // Create a GitLab Release with auto-generated notes
    '@semantic-release/gitlab',
  ],
};
