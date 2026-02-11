// apps/api/src/catalog/clients/types.ts
// Backstage Catalog API response types (matching real API structure)

/**
 * Backstage relation object
 * Note: targetRef comes from Backstage API with full entity ref format,
 * but we extract just the name when storing in our DB.
 */
export interface BackstageRelation {
  type: string;      // "ownedBy" | "basedOn" | "partOf" | "childOf"
  targetRef: string; // Full Backstage ref (e.g., "group:default/team-name") - we extract the name
}

/**
 * Backstage Component entity (type=service)
 * Fields we actually use from the API response
 */
export interface BackstageComponent {
  kind: 'Component';
  metadata: {
    name: string;
    title?: string;
    namespace?: string;
    description?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec: {
    type: string;     // "service"
    lifecycle: string;
    owner: string;    // "team-name" (without prefix)
    system?: string;  // "system-name" (without prefix)
  };
  relations?: BackstageRelation[];
}

/**
 * Backstage Group entity (type=team or type=group)
 * Fields we actually use from the API response
 */
export interface BackstageGroup {
  kind: 'Group';
  metadata: {
    name: string;
    title?: string;
    namespace?: string;
    description?: string;
  };
  spec: {
    type: string;  // "team" | "group"
    parent?: string;
    profile?: {
      displayName?: string;
    };
  };
  relations?: BackstageRelation[];
}
