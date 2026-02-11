// apps/api/src/catalog/index.ts
// Catalog layer exports

export { BackstageCatalogClient } from './clients/index.js';
export type { BackstageClientConfig } from './clients/index.js';

export { CatalogRepository } from './repository/index.js';
export type { GroupInput, ServiceInput, ServiceMetadata } from './repository/index.js';

export { CatalogSyncService } from './sync/index.js';
export type { CatalogSyncConfig, CatalogSyncStats, CatalogHealth } from './sync/index.js';

export { ServiceDirectory, ServiceNotFoundError } from './directory/index.js';
export type { ServiceIdentity, TeamIdentity, GroupIdentity, ListServicesFilter } from './directory/index.js';
