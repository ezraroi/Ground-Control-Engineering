// apps/api/src/domain/entities/service.ts
// Service identity from Backstage catalog

/**
 * Service metadata from Backstage annotations
 * Stored as JSONB in the database
 */
export interface ServiceMetadata {
  projectPath?: string;  // GitLab project path
  projectId?: string;    // GitLab project ID
  projectName?: string;  // Canonical service name without deployment unit (used by DataDog APM)
  k8sCluster?: string;   // Kubernetes cluster name
  [key: string]: string | undefined;
}

export interface ServiceIdentity {
  id: string;           // Service ID (e.g. "payment-service")
  displayName: string;  // Human-readable name (from metadata.title or metadata.name)
  teamId: string;       // Team ID (e.g. "platform-team")
  groupId?: string;     // Parent group ID (team's parent in org hierarchy)
  repoUrl?: string;
  tier?: string;        // e.g. "TIER_1", "TIER_2"
  lifecycle?: string;   // e.g. "production", "experimental"
  cluster?: string;     // K8s cluster ID (e.g. "orange") from Backstage annotation
  serviceMetadata?: ServiceMetadata;  // Additional metadata from Backstage annotations
}
