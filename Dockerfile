# Dockerfile
# Multi-stage build for Ground Control (API + Web)

# Stage 1: Build
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package manifests for all workspaces
COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/
COPY packages/shared/package*.json ./packages/shared/

# Copy files needed by postinstall (build shared + db:generate)
COPY tsconfig.json ./
COPY packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/prisma.config.ts ./apps/api/prisma.config.ts

# Install dependencies (postinstall builds shared + generates Prisma client)
RUN npm ci

# Copy remaining source
COPY apps/api ./apps/api
COPY apps/web ./apps/web

# Build API → Web (shared already built by postinstall)
RUN npm run build --workspace=apps/api
RUN npm run build --workspace=apps/web

# Stage 2: Production
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

# Create non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 api

# Copy workspace root config
COPY --from=builder /app/package*.json ./

# Copy API built artifacts
COPY --from=builder /app/apps/api/package*.json ./apps/api/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts

# Copy shared package
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package*.json ./packages/shared/

# Copy web built static files
COPY --from=builder /app/apps/web/dist ./apps/web/dist

# Install production dependencies only (skip postinstall — already built)
RUN npm ci --workspace=apps/api --omit=dev --ignore-scripts

# Prisma CLI for init-container migrations (prisma migrate deploy)
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines

USER api

EXPOSE 8080

CMD ["node", "apps/api/dist/index.js"]
