# Ground Control

Engineering excellence coaching platform — measures services, awards achievements, and recommends prioritized upgrades.

> **New here?** Start with the [product and architecture docs](documents/) to understand the domain model before diving into code.

## Quick Start

### Prerequisites

- Node.js 20+
- Docker (PostgreSQL + Redis for local dev, Testcontainers for integration tests)

### Setup

```bash
# 1. Start infrastructure
docker-compose up -d

# 2. Install dependencies
npm install

# 3. Configure environment
cp apps/api/.env.example apps/api/.env

# 4. Setup database
npm run db:generate
npm run db:push

# 5. Start dev servers
npm run dev
```

| Service | URL |
|---------|-----|
| Web | http://localhost:3000 |
| API | http://localhost:3001 |
| Swagger | http://localhost:3001/docs |

### Seed Data

Generate realistic test scans for local development:

```bash
npm run generate:scans
```

## Project Layout

```
ground-control/
├── apps/
│   ├── api/                          # Backend (Fastify + BullMQ + Prisma)
│   │   ├── src/
│   │   │   ├── api/                  # REST controllers, route schemas
│   │   │   ├── catalog/              # Backstage catalog sync & service directory
│   │   │   ├── config/               # YAML configs (pillars, rulepacks, spotlights, focus modes)
│   │   │   │   └── rulepacks/        # One YAML file per rulepack
│   │   │   ├── db/                   # Prisma client, repositories, query services
│   │   │   ├── domain/               # Entities, interfaces, momentum, readiness
│   │   │   ├── engine/               # Core engine (immutable by design)
│   │   │   │   ├── checks/           # Parameterized evaluators (common, ci, gitops, datadog, safety-net)
│   │   │   │   ├── collectors/       # Signal gatherers (git, gitops, ci, datadog, sonic)
│   │   │   │   ├── contexts/         # Typed context registry
│   │   │   │   ├── core/             # Orchestrator
│   │   │   │   └── registries/       # Check & collector plugin registries
│   │   │   ├── enrichment/           # Thresholds, badge evaluation, scoring policy
│   │   │   ├── lib/                  # Logger, metrics, instrumentation
│   │   │   ├── queue/                # BullMQ producer, worker, scheduler
│   │   │   └── view-layer/           # Aggregators, recommendation engines, vocabulary
│   │   ├── prisma/                   # Database schema
│   │   └── test/
│   │       ├── unit/                 # Fast tests, no Docker
│   │       ├── integration/          # Full-stack with Testcontainers
│   │       ├── helpers/              # Factories, test DB, test app
│   │       └── setup/               # Testcontainers global setup
│   │
│   └── web/                          # Frontend (React + Vite + Tailwind + shadcn/ui)
│       └── src/
│           ├── components/
│           │   ├── service/          # Flight Deck (service-level view)
│           │   ├── team/             # Squad Console (team-level view)
│           │   ├── shared/           # Cross-view components
│           │   ├── drawers/          # Drawer system (briefs, telemetry)
│           │   └── ui/              # shadcn/ui primitives
│           ├── hooks/                # React Query hooks, view state, navigation
│           ├── lib/                  # API client, visual configs, utilities
│           └── views/                # Page-level views (MissionMap, SquadConsole, FlightDeck)
│
├── packages/
│   └── shared/                       # Shared TypeScript types (API contracts)
│
├── scripts/                          # Dev utilities (test scan generator)
├── documents/                        # Product specs & architecture docs
├── docker-compose.yml                # Local PostgreSQL 16 + Redis 7
└── package.json                      # Workspace root
```

## Development

### Dev Servers

```bash
npm run dev          # API + Web concurrently
npm run dev:api      # API only (tsx watch, hot-reload)
npm run dev:web      # Web only (Vite HMR)
```

### Shared Package

The `packages/shared` package holds TypeScript types shared between API and Web. After editing it:

```bash
npm run build --workspace=packages/shared
```

Both apps pick up changes on next import resolution.

### Database (Prisma)

```bash
npm run db:generate   # Regenerate Prisma client after schema changes
npm run db:push       # Push schema to local DB (no migration file)
npm run db:migrate    # Create and apply a migration
npm run db:reset      # Drop, recreate, and rerun migrations
npm run db:studio     # Visual database browser
```

Schema lives at `apps/api/prisma/schema.prisma`.

### Type Checking and Linting

```bash
npm run typecheck     # All workspaces
npm run lint          # All workspaces
```

## Testing

Vitest with separate configs for unit and integration tests.

> **Never run `npx vitest` directly.** Always use the npm scripts below. They use workspace-specific vitest configs that wire up Testcontainers for Postgres/Redis. Running vitest directly skips container startup and causes integration tests to fail.

```bash
npm run test              # All tests (unit + integration)
npm run test:unit         # Unit tests only — fast, no Docker
npm run test:integration  # Integration tests — requires Docker
npm run test:watch        # Unit tests in watch mode
```

### Where Tests Live

```
apps/api/test/
├── unit/                  # Pure logic, no DB, no network
│   ├── config/            # YAML config validation
│   ├── enrichment/        # Badge evaluation, scoring, readiness
│   ├── checks/            # Individual check logic
│   ├── view-layer/        # Aggregators, recommendations
│   └── ...
├── integration/           # Full-stack with real DB + Redis
│   ├── v2-api-contracts.test.ts
│   ├── safety-net-pipeline.test.ts
│   └── ...
└── helpers/
    ├── factories.ts       # Test data builders
    ├── db.ts              # DB setup/teardown
    └── test-app.ts        # Fastify test server bootstrap
```

### Writing Tests

- Unit tests go in `test/unit/`, mirroring the `src/` structure
- Integration tests go in `test/integration/`
- Use factories from `test/helpers/factories.ts` for consistent test data
- File naming: `*.test.ts`

## Commit Conventions

This repo uses [Conventional Commits](https://www.conventionalcommits.org/) enforced by commitlint + husky. Every commit message must start with a type prefix:

```
<type>(<scope>): <description>
```

Scope is optional. Description can use any casing.

| Prefix | When to use | Release effect |
|--------|-------------|----------------|
| `feat:` | New capability | minor (0.**1**.0) |
| `fix:` | Bug fix | patch (0.0.**1**) |
| `chore:` | Tooling, CI, deps | no release |
| `refactor:` | Code restructure | patch |
| `perf:` | Performance improvement | patch |
| `docs:` | Documentation only | no release |

Valid scopes: `api`, `web`, `shared`, `ci`, `deps`, `docs`.

Examples:

```
feat(api): Add Spotlight Card Filtering by Team
fix(web): Correct Tooltip Overflow in Flight Deck
chore(ci): Update DinD Image to 24.0.7
refactor: Restructure Scan Pipeline
```

### Husky setup for GUI commits (one-time, per machine)

If you commit from a GUI (Cursor, VS Code) and get `node: not found`, create `~/.config/husky/init.sh`:

```bash
# For nvm users:
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
```

## CI/CD and Release Process

Releases are fully automated. Every merge to `master` that contains releasable commits produces a new semver version, a git tag, a GitLab Release, and a Docker image pushed to ECR.

### Pipeline Types

The CI pipeline runs in three modes depending on what triggered it:

| Trigger | Stages that run | Purpose |
|---------|----------------|---------|
| Merge request opened/updated | validate, test, build | Quality gate — nothing is published |
| Push to `master` (MR merge) | validate, test, build, release | semantic-release bumps version, creates git tag `vX.Y.Z` |
| Tag push (`vX.Y.Z`) | containerize | Docker build + push to ECR with the semver tag |

The tag pipeline is triggered automatically when semantic-release pushes a new tag. Validate, test, and build are skipped in the tag pipeline because the code was already verified on the master pipeline that created the tag.

### How Versioning Works

1. All commits follow [Conventional Commits](https://www.conventionalcommits.org/) (enforced by commitlint + husky).
2. On merge to `master`, [semantic-release](https://github.com/semantic-release/semantic-release) analyzes new commits since the last tag.
3. It determines the version bump based on commit types:

| Commit type | Version bump |
|-------------|-------------|
| `feat:` | minor (0.**1**.0) |
| `fix:`, `perf:`, `refactor:` | patch (0.0.**1**) |
| `BREAKING CHANGE:` | major (**1**.0.0) |
| `chore:`, `docs:` | no release |

4. semantic-release then:
   - Updates `package.json` version
   - Generates `CHANGELOG.md`
   - Updates the production deployment manifest (`.af/deployments/ground-control-default/environments/production/euw1/deployment.yaml`) with the new image version
   - Commits these files back to `master` (with `[skip ci]`)
   - Creates a git tag (e.g. `v1.2.3`)
   - Creates a GitLab Release with auto-generated notes

### Automatic Production Deployment

When the release commit is pushed to `master`, the deployment manifest is updated with the new image version. This means **merging to master triggers an automatic production deployment** once the Docker image is built and pushed to ECR.

The deployment manifest update changes both the init container and main container images:
```yaml
image: 092574054921.dkr.ecr.eu-west-1.amazonaws.com/prd/ground-control-default:vX.Y.Z
```

### Docker Image Tagging

When the tag pipeline runs, the containerize job builds the Docker image and pushes it to ECR with two tags:

- **`vX.Y.Z`** — the semver version (immutable, used in production manifests)
- **`latest`** — always points to the most recent release

Images are pushed to: `092574054921.dkr.ecr.eu-west-1.amazonaws.com/tmp/ground-control-default`

### Prerequisites

The release pipeline relies on a **Project Access Token** (`GITLAB_TOKEN`) that is already configured as a protected+masked CI/CD variable. semantic-release uses it to push tags, commit the changelog back to `master`, and create GitLab Releases.

The token's bot user is added to the protected `master` branch's "Allowed to push" list, which lets semantic-release push commits and tags directly to `master` without being blocked by branch protection.

### Bootstrapping the First Release

If no git tags exist yet, semantic-release will analyze all commits from the beginning of time. To scope the first automatic release cleanly, create an initial tag manually:

```bash
git tag v0.1.0
git push origin v0.1.0
```

After this, every MR merge with releasable commits will produce the next version automatically.

## Environment Variables

Create `apps/api/.env` from `apps/api/.env.example`. Defaults work with docker-compose for local dev.

### Core

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql://groundcontrol:groundcontrol@localhost:5432/groundcontrol` | PostgreSQL connection |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection (BullMQ) |
| `API_PORT` | `3001` | API server port |
| `API_HOST` | `0.0.0.0` | API bind address |
| `LOG_LEVEL` | `debug` | Pino log level |

### Integrations

| Variable | Default | Description |
|----------|---------|-------------|
| `BACKSTAGE_URL` | `https://platform.appsflyer.engineering` | Backstage instance URL |
| `BACKSTAGE_TOKEN` | — | Backstage API token |
| `GITLAB_URL` | — | GitLab instance URL (enables git, gitops, CI, sonic collectors) |
| `GITLAB_TOKEN` | — | GitLab API token (`read_repository` scope) |
| `DD_API_KEY` | — | Datadog API key (enables runtime stability checks) |
| `DD_APP_KEY` | — | Datadog App key |
| `DD_SITE` | `datadoghq.eu` | Datadog site |
| `DD_APM_ENV` | `prod` | Datadog APM environment |

### Queue and Scheduling

| Variable | Default | Description |
|----------|---------|-------------|
| `WORKER_CONCURRENCY` | `3` | Parallel scan jobs |
| `ENABLE_SCHEDULER` | `false` | Enable cron-based scan scheduling |
| `SCAN_CRON` | `0 6,18 * * *` | Cron expression (6 AM + 6 PM UTC) |

### Dev Flags

| Variable | Default | Description |
|----------|---------|-------------|
| `SKIP_CATALOG_SYNC` | `false` | Skip Backstage sync on startup |
| `SKIP_WORKER` | `false` | Disable BullMQ worker (API-only mode) |
| `CATALOG_SYNC_INTERVAL_MS` | `3600000` | Sync interval (ms) |
| `CATALOG_SYNC_ON_STARTUP` | `true` | Run sync on startup |
| `CATALOG_SYNC_TIMEOUT_MS` | `300000` | Sync timeout (ms) |
| `VITALITY_LOOKBACK_SCANS` | `10` | Historical scans searched for `lastPassedAt` |

## Extending Ground Control

### Add a Check

1. Create a file in `apps/api/src/engine/checks/` (pick the relevant subdirectory)
2. Implement the `DefinedCheck<P>` interface:

```typescript
import { z } from 'zod';
import type { DefinedCheck, MeasurementResult } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';

const ParamsSchema = z.object({ max: z.number() });

export const MyCheck: DefinedCheck<z.output<typeof ParamsSchema>> = {
  id: 'my_check',
  name: 'My Check',
  windowType: 'STATIC',  // STATIC -> Core achievement, ROLLING -> Circuit achievement
  schema: ParamsSchema,

  run(context: EvaluationContext, params): MeasurementResult {
    const data = context.get<MyData>('contextKey');
    if (!data) {
      const error = context._errors['contextKey'];
      return {
        observedValue: null,
        displayValue: 'N/A',
        error: { kind: error?.kind ?? 'COLLECTOR_FAILED', message: '...', missingContextKey: 'contextKey' },
      };
    }
    return {
      observedValue: { value: data.metric },
      displayValue: `${data.metric} items`,   // Human-readable, no raw numbers
    };
  },
};
```

3. Register in `apps/api/src/engine/checks/index.ts`
4. Reference `checkId` in a rulepack YAML
5. Write unit tests in `test/unit/checks/`

### Add a Rulepack

Create a YAML file in `apps/api/src/config/rulepacks/`:

```yaml
id: my_rulepack
name: My Rulepack
description: What this measures and why.
pillarId: production_health      # Must reference a valid pillar
weight: 100

badge:
  type: GATEKEEPER               # or LADDER (requires thresholds: { gold, silver, bronze })
  baseline: PASS                  # PASS | NONE for GATEKEEPER; BRONZE | SILVER | GOLD | NONE for LADDER

# Optional: skip for services without this telemetry
applicableWhen:
  contextKey: datadog

rules:
  - ruleId: my_rule              # Globally unique
    name: Human-readable name
    checkId: my_check            # Registered check ID
    params: { max: 5 }
    threshold:                   # Required for GATEKEEPER rules
      field: value
      operator: lte
      value: 5
    implication: Why the current state is harmful.
    remediation: How to fix it.
    impact: HIGH                 # HIGH | MEDIUM | LOW
    effort: SMALL                # SMALL | MODERATE | SIGNIFICANT
    missingSignalText: What to connect when telemetry is absent.
    tags: [faster-recovery]
```

Config is validated at startup (Zod schemas + semantic checks). Invalid config prevents the server from starting.

### Add a Collector

1. Create a directory in `apps/api/src/engine/collectors/`
2. Implement the collector (returns typed data or error context)
3. Register in `apps/api/src/engine/collectors/index.ts`
4. Checks access it via `context.get<MyData>('my_key')`

### Add an API Endpoint

1. Define Zod schemas in `apps/api/src/api/schemas/`
2. Create or extend a controller in `apps/api/src/api/controllers/`
3. Register the route in `apps/api/src/api/routes.ts`
4. Swagger docs auto-generate from Zod schemas

### Add a Frontend Component

- Domain text comes from the API — **never hardcode labels or descriptions**
- Recommendation visuals: import from `src/lib/recommendation-visuals.ts` (single source of truth)
- Achievement badges: use `src/components/shared/AchievementBadge.tsx`
- Impact/effort: import from `src/lib/impact-effort.ts`
- Data fetching: use hooks in `src/hooks/` (TanStack Query wrappers)

## Scripts Reference

| Script | Description |
|--------|-------------|
| `npm run dev` | Start API + Web concurrently |
| `npm run dev:api` | API with hot-reload (tsx watch) |
| `npm run dev:web` | Vite dev server |
| `npm run build` | Build all (shared -> api -> web) |
| `npm run build:api` | Build API only |
| `npm run build:web` | Build Web only |
| `npm run typecheck` | TypeScript check, all workspaces |
| `npm run lint` | Lint all workspaces |
| `npm run test` | All tests (unit + integration) |
| `npm run test:unit` | Unit tests only |
| `npm run test:integration` | Integration tests (requires Docker) |
| `npm run test:watch` | Unit tests in watch mode |
| `npm run db:generate` | Regenerate Prisma client |
| `npm run db:migrate` | Create and run migrations |
| `npm run db:push` | Push schema to DB (no migration) |
| `npm run db:reset` | Reset DB and rerun migrations |
| `npm run db:studio` | Open Prisma Studio |
| `npm run clean` | Remove all node_modules and dist |
| `npm run generate:scans` | Generate test scan data |

## Understanding the Product

Ground Control's domain model, evaluation pipeline, scoring algorithms, and UX philosophy are documented separately from this codebase guide. Start here:

| Document | What it covers |
|----------|----------------|
| [Constitution](documents/Ground%20Control%20Constitution.md) | Immutable core definitions — hierarchy, states, achievements, readiness, momentum |
| [Technical Design Spec](documents/Master%20Technical%20Design%20Specification_%20Ground%20Control%20Platform_v3.md) | Implementation architecture — data flow, interfaces, scoring, DB design, queue system |
| [Product Definition V4](documents/Product%20Definition_%20Ground%20Control%20-%20V4.md) | UX philosophy, guardrails, tone, celebration model, view specs |
| [Charter v4.0](documents/Ground%20Control%20Charter%20v4.0.md) | Cultural intent and behavioral principles |
| [Drawer System Architecture](documents/Ground%20Control%20%E2%80%94%20Drawer%20System%20Architecture.md) | Drawer navigation, brief API, drill-down patterns |
| [Component Contracts](documents/Component%20Contracts%20%28Implementation%20Constitution%29.md) | Frontend component responsibilities and data contracts |
| [Flight Deck Spec](documents/Ground%20Control%20%E2%80%94%20Flight%20Deck%20%28Service%20View%29%20V4.md) | Service-level view specification |
| [Mission Map Spec](documents/Ground%20Control%20%E2%80%94%20Mission%20Map%20%28Main%20View%29%20V2.md) | Organization-level view specification |
| [Squad Console Spec](documents/Ground%20Control%20%E2%80%94%20Squad%20Console%20%28Team%20View%29%20V2.md) | Team-level view specification |
| [Tests Philosophy](documents/Ground%20Control%20Tests%20Philosophy.md) | Testing strategy and conventions |
