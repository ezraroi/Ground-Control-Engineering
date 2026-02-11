// apps/api/test/unit/gitops/k8s-manifest-parser.test.ts
// Unit tests for K8s manifest parser - resource extraction by kind

import { describe, it, expect } from 'vitest';
import {
  parseK8sResources,
  parseWorkload,
  parseConfigMap,
  parseSecret,
  parseService,
  categorizeResources,
  parseContainerImage,
} from '../../../src/engine/collectors/gitops/parsers/k8s-manifest-parser.js';
import type { K8sResource } from '../../../src/engine/collectors/gitops/types.js';

// ============================================================
// Test Fixtures - Minimal K8s manifests
// ============================================================

function createDeploymentDoc(overrides: Record<string, unknown> = {}) {
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      name: 'my-deployment',
      namespace: 'my-namespace',
    },
    spec: {
      template: {
        spec: {
          containers: [
            {
              name: 'main',
              image: 'nginx:latest',
            },
          ],
        },
      },
    },
    ...overrides,
  };
}

function createRolloutDoc(overrides: Record<string, unknown> = {}) {
  return {
    apiVersion: 'argoproj.io/v1alpha1',
    kind: 'Rollout',
    metadata: {
      name: 'my-rollout',
      namespace: 'my-namespace',
    },
    spec: {
      template: {
        spec: {
          containers: [
            {
              name: 'main',
              image: 'nginx:latest',
            },
          ],
        },
      },
    },
    ...overrides,
  };
}

function createConfigMapDoc(overrides: Record<string, unknown> = {}) {
  return {
    apiVersion: 'v1',
    kind: 'ConfigMap',
    metadata: {
      name: 'my-config',
      namespace: 'my-namespace',
    },
    data: {
      DB_HOST: 'localhost',
      DB_PORT: '5432',
    },
    ...overrides,
  };
}

function createSecretDoc(overrides: Record<string, unknown> = {}) {
  return {
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: {
      name: 'my-secret',
      namespace: 'my-namespace',
    },
    data: {
      password: 'c2VjcmV0', // base64 encoded
    },
    ...overrides,
  };
}

function createServiceDoc(overrides: Record<string, unknown> = {}) {
  return {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: 'my-service',
      namespace: 'my-namespace',
    },
    spec: {
      type: 'ClusterIP',
      ports: [
        { port: 80, targetPort: 8080, protocol: 'TCP' },
      ],
    },
    ...overrides,
  };
}

// ============================================================
// parseK8sResources
// ============================================================

describe('parseK8sResources', () => {
  it('parses valid K8s documents', () => {
    const docs = [createDeploymentDoc(), createConfigMapDoc()];

    const resources = parseK8sResources(docs);

    expect(resources).toHaveLength(2);
    expect(resources[0].kind).toBe('Deployment');
    expect(resources[1].kind).toBe('ConfigMap');
  });

  it('skips non-object documents', () => {
    const docs = [null, undefined, 'string', 123, createDeploymentDoc()];

    const resources = parseK8sResources(docs);

    expect(resources).toHaveLength(1);
    expect(resources[0].kind).toBe('Deployment');
  });

  it('skips documents without apiVersion', () => {
    const docs = [
      { kind: 'Deployment', metadata: { name: 'test' } },
      createDeploymentDoc(),
    ];

    const resources = parseK8sResources(docs);

    expect(resources).toHaveLength(1);
  });

  it('skips documents without kind', () => {
    const docs = [
      { apiVersion: 'v1', metadata: { name: 'test' } },
      createDeploymentDoc(),
    ];

    const resources = parseK8sResources(docs);

    expect(resources).toHaveLength(1);
  });

  it('skips documents without metadata', () => {
    const docs = [
      { apiVersion: 'v1', kind: 'ConfigMap' },
      createDeploymentDoc(),
    ];

    const resources = parseK8sResources(docs);

    expect(resources).toHaveLength(1);
  });

  it('skips documents without metadata.name', () => {
    const docs = [
      { apiVersion: 'v1', kind: 'ConfigMap', metadata: {} },
      createDeploymentDoc(),
    ];

    const resources = parseK8sResources(docs);

    expect(resources).toHaveLength(1);
  });

  it('extracts namespace when present', () => {
    const docs = [createDeploymentDoc()];

    const resources = parseK8sResources(docs);

    expect(resources[0].namespace).toBe('my-namespace');
  });

  it('handles missing namespace', () => {
    const docs = [
      {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: { name: 'test' },
        data: {},
      },
    ];

    const resources = parseK8sResources(docs);

    expect(resources[0].namespace).toBeUndefined();
  });

  it('returns empty array for empty input', () => {
    const resources = parseK8sResources([]);

    expect(resources).toEqual([]);
  });
});

// ============================================================
// parseWorkload - Deployment
// ============================================================

describe('parseWorkload', () => {
  describe('Deployment parsing', () => {
    it('parses basic Deployment', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        namespace: 'my-ns',
        spec: createDeploymentDoc().spec,
      };

      const workload = parseWorkload(resource);

      expect(workload).not.toBeNull();
      expect(workload?.kind).toBe('Deployment');
      expect(workload?.name).toBe('my-deployment');
      expect(workload?.namespace).toBe('my-ns');
      expect(workload?.containerNames).toContain('main');
    });

    it('returns null for non-workload kinds', () => {
      const resource: K8sResource = {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        name: 'my-config',
        spec: {},
      };

      const workload = parseWorkload(resource);

      expect(workload).toBeNull();
    });

    it('returns null when spec is missing', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
      };

      const workload = parseWorkload(resource);

      expect(workload).toBeNull();
    });

    it('returns null when pod spec is missing', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: { template: {} },
      };

      const workload = parseWorkload(resource);

      expect(workload).toBeNull();
    });
  });

  describe('Rollout parsing', () => {
    it('parses Argo Rollout', () => {
      const resource: K8sResource = {
        apiVersion: 'argoproj.io/v1alpha1',
        kind: 'Rollout',
        name: 'my-rollout',
        namespace: 'my-ns',
        spec: createRolloutDoc().spec,
      };

      const workload = parseWorkload(resource);

      expect(workload).not.toBeNull();
      expect(workload?.kind).toBe('Rollout');
      expect(workload?.name).toBe('my-rollout');
    });
  });

  describe('ConfigMap reference extraction', () => {
    it('extracts ConfigMap ref from envFrom', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  envFrom: [
                    { configMapRef: { name: 'app-config' } },
                  ],
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.configMapRefs).toHaveLength(1);
      expect(workload?.configMapRefs[0]).toEqual({
        configMapName: 'app-config',
        usage: 'envFrom',
        containerName: 'main',
      });
    });

    it('extracts ConfigMap ref from env.valueFrom.configMapKeyRef', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  env: [
                    {
                      name: 'DB_HOST',
                      valueFrom: {
                        configMapKeyRef: {
                          name: 'db-config',
                          key: 'host',
                        },
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.configMapRefs).toHaveLength(1);
      expect(workload?.configMapRefs[0]).toEqual({
        configMapName: 'db-config',
        usage: 'envValueFrom',
        containerName: 'main',
      });
    });

    it('extracts ConfigMap ref from volume', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [{ name: 'main' }],
              volumes: [
                {
                  name: 'config-volume',
                  configMap: { name: 'file-config' },
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.configMapRefs).toHaveLength(1);
      expect(workload?.configMapRefs[0]).toEqual({
        configMapName: 'file-config',
        usage: 'volume',
        containerName: '*',
      });
    });

    it('extracts multiple ConfigMap refs from different sources', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  envFrom: [{ configMapRef: { name: 'env-config' } }],
                  env: [
                    {
                      name: 'KEY',
                      valueFrom: { configMapKeyRef: { name: 'key-config', key: 'k' } },
                    },
                  ],
                },
              ],
              volumes: [
                { name: 'vol', configMap: { name: 'vol-config' } },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.configMapRefs).toHaveLength(3);
      expect(workload?.configMapRefs.map((r) => r.configMapName)).toEqual([
        'env-config',
        'key-config',
        'vol-config',
      ]);
    });
  });

  describe('Secret reference extraction', () => {
    it('extracts Secret ref from envFrom', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  envFrom: [{ secretRef: { name: 'app-secrets' } }],
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.secretRefs).toHaveLength(1);
      expect(workload?.secretRefs[0]).toEqual({
        secretName: 'app-secrets',
        usage: 'envFrom',
        containerName: 'main',
      });
    });

    it('extracts Secret ref from env.valueFrom.secretKeyRef', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  env: [
                    {
                      name: 'PASSWORD',
                      valueFrom: {
                        secretKeyRef: { name: 'db-secrets', key: 'password' },
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.secretRefs).toHaveLength(1);
      expect(workload?.secretRefs[0]).toEqual({
        secretName: 'db-secrets',
        usage: 'envValueFrom',
        containerName: 'main',
      });
    });

    it('extracts Secret ref from volume', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [{ name: 'main' }],
              volumes: [
                {
                  name: 'secret-volume',
                  secret: { secretName: 'tls-secret' },
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.secretRefs).toHaveLength(1);
      expect(workload?.secretRefs[0]).toEqual({
        secretName: 'tls-secret',
        usage: 'volume',
        containerName: '*',
      });
    });
  });

  describe('multiple containers', () => {
    it('extracts refs from multiple containers', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  envFrom: [{ configMapRef: { name: 'main-config' } }],
                },
                {
                  name: 'sidecar',
                  envFrom: [{ configMapRef: { name: 'sidecar-config' } }],
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.containerNames).toEqual(['main', 'sidecar']);
      expect(workload?.configMapRefs).toHaveLength(2);
      expect(workload?.configMapRefs[0].containerName).toBe('main');
      expect(workload?.configMapRefs[1].containerName).toBe('sidecar');
    });

    it('extracts refs from initContainers', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [{ name: 'main' }],
              initContainers: [
                {
                  name: 'init',
                  envFrom: [{ configMapRef: { name: 'init-config' } }],
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.containerNames).toContain('init');
      expect(workload?.configMapRefs).toHaveLength(1);
      expect(workload?.configMapRefs[0].containerName).toBe('init');
    });
  });

  describe('probe detection', () => {
    it('detects readinessProbe', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  readinessProbe: {
                    httpGet: { path: '/health', port: 8080 },
                  },
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.hasReadinessProbe).toBe(true);
      expect(workload?.hasLivenessProbe).toBe(false);
    });

    it('detects livenessProbe', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  livenessProbe: {
                    httpGet: { path: '/alive', port: 8080 },
                  },
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.hasLivenessProbe).toBe(true);
      expect(workload?.hasReadinessProbe).toBe(false);
    });

    it('detects both probes', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [
                {
                  name: 'main',
                  readinessProbe: { httpGet: { path: '/ready', port: 8080 } },
                  livenessProbe: { httpGet: { path: '/alive', port: 8080 } },
                },
              ],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.hasReadinessProbe).toBe(true);
      expect(workload?.hasLivenessProbe).toBe(true);
    });

    it('returns false when no probes defined', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [{ name: 'main' }],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.hasReadinessProbe).toBe(false);
      expect(workload?.hasLivenessProbe).toBe(false);
    });
  });

  describe('empty/missing fields', () => {
    it('handles empty containers array', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.containerNames).toEqual([]);
      expect(workload?.configMapRefs).toEqual([]);
    });

    it('handles missing envFrom', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [{ name: 'main' }],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.configMapRefs).toEqual([]);
    });

    it('handles missing volumes', () => {
      const resource: K8sResource = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: {
          template: {
            spec: {
              containers: [{ name: 'main' }],
            },
          },
        },
      };

      const workload = parseWorkload(resource);

      expect(workload?.configMapRefs).toEqual([]);
      expect(workload?.secretRefs).toEqual([]);
    });
  });
});

// ============================================================
// parseConfigMap
// ============================================================

describe('parseConfigMap', () => {
  it('parses ConfigMap with data', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      name: 'my-config',
      namespace: 'my-ns',
      data: {
        DB_HOST: 'localhost',
        DB_PORT: '5432',
        CONFIG_FILE: 'content...',
      },
    };

    const configMap = parseConfigMap(resource);

    expect(configMap).not.toBeNull();
    expect(configMap?.name).toBe('my-config');
    expect(configMap?.namespace).toBe('my-ns');
    expect(configMap?.keys).toEqual(['DB_HOST', 'DB_PORT', 'CONFIG_FILE']);
  });

  it('handles empty data', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      name: 'empty-config',
      data: {},
    };

    const configMap = parseConfigMap(resource);

    expect(configMap?.keys).toEqual([]);
  });

  it('handles missing data', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      name: 'no-data-config',
    };

    const configMap = parseConfigMap(resource);

    expect(configMap?.keys).toEqual([]);
  });

  it('returns null for non-ConfigMap', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
    };

    const configMap = parseConfigMap(resource);

    expect(configMap).toBeNull();
  });
});

// ============================================================
// parseSecret
// ============================================================

describe('parseSecret', () => {
  it('parses Secret with data', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'Secret',
      name: 'my-secret',
      namespace: 'my-ns',
      data: {
        username: 'YWRtaW4=',
        password: 'c2VjcmV0',
      },
    };

    const secret = parseSecret(resource);

    expect(secret).not.toBeNull();
    expect(secret?.name).toBe('my-secret');
    expect(secret?.keys).toEqual(['username', 'password']);
  });

  it('handles empty data', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'Secret',
      name: 'empty-secret',
      data: {},
    };

    const secret = parseSecret(resource);

    expect(secret?.keys).toEqual([]);
  });

  it('returns null for non-Secret', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      name: 'my-config',
    };

    const secret = parseSecret(resource);

    expect(secret).toBeNull();
  });
});

// ============================================================
// parseService
// ============================================================

describe('parseService', () => {
  it('parses Service with ports', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'Service',
      name: 'my-service',
      namespace: 'my-ns',
      spec: {
        type: 'ClusterIP',
        ports: [
          { port: 80, targetPort: 8080, protocol: 'TCP' },
          { port: 443, targetPort: 8443, protocol: 'TCP' },
        ],
      },
    };

    const service = parseService(resource);

    expect(service).not.toBeNull();
    expect(service?.name).toBe('my-service');
    expect(service?.serviceType).toBe('ClusterIP');
    expect(service?.ports).toHaveLength(2);
    expect(service?.ports[0]).toEqual({ port: 80, targetPort: 8080, protocol: 'TCP' });
  });

  it('handles LoadBalancer type', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'Service',
      name: 'lb-service',
      spec: {
        type: 'LoadBalancer',
        ports: [{ port: 80, targetPort: 8080 }],
      },
    };

    const service = parseService(resource);

    expect(service?.serviceType).toBe('LoadBalancer');
  });

  it('handles missing type', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'Service',
      name: 'no-type-service',
      spec: {
        ports: [{ port: 80 }],
      },
    };

    const service = parseService(resource);

    expect(service?.serviceType).toBeUndefined();
  });

  it('handles missing ports', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'Service',
      name: 'no-ports-service',
      spec: {},
    };

    const service = parseService(resource);

    expect(service?.ports).toEqual([]);
  });

  it('returns null for non-Service', () => {
    const resource: K8sResource = {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      name: 'my-config',
    };

    const service = parseService(resource);

    expect(service).toBeNull();
  });
});

// ============================================================
// categorizeResources
// ============================================================

describe('categorizeResources', () => {
  it('categorizes resources by kind', () => {
    const resources: K8sResource[] = [
      {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        name: 'my-deployment',
        spec: { template: { spec: { containers: [{ name: 'main' }] } } },
      },
      {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        name: 'my-config',
        data: { key: 'value' },
      },
      {
        apiVersion: 'v1',
        kind: 'Secret',
        name: 'my-secret',
        data: { key: 'dmFsdWU=' },
      },
      {
        apiVersion: 'v1',
        kind: 'Service',
        name: 'my-service',
        spec: { ports: [{ port: 80 }] },
      },
    ];

    const result = categorizeResources(resources);

    expect(result.workloads).toHaveLength(1);
    expect(result.configMaps).toHaveLength(1);
    expect(result.secrets).toHaveLength(1);
    expect(result.services).toHaveLength(1);
  });

  it('categorizes Rollout as workload', () => {
    const resources: K8sResource[] = [
      {
        apiVersion: 'argoproj.io/v1alpha1',
        kind: 'Rollout',
        name: 'my-rollout',
        spec: { template: { spec: { containers: [{ name: 'main' }] } } },
      },
    ];

    const result = categorizeResources(resources);

    expect(result.workloads).toHaveLength(1);
    expect(result.workloads[0].kind).toBe('Rollout');
  });

  it('ignores unknown kinds', () => {
    const resources: K8sResource[] = [
      {
        apiVersion: 'v1',
        kind: 'ServiceAccount',
        name: 'my-sa',
      },
      {
        apiVersion: 'autoscaling/v2',
        kind: 'HorizontalPodAutoscaler',
        name: 'my-hpa',
      },
    ];

    const result = categorizeResources(resources);

    expect(result.workloads).toHaveLength(0);
    expect(result.configMaps).toHaveLength(0);
    expect(result.secrets).toHaveLength(0);
    expect(result.services).toHaveLength(0);
  });

  it('returns empty arrays for empty input', () => {
    const result = categorizeResources([]);

    expect(result.workloads).toEqual([]);
    expect(result.configMaps).toEqual([]);
    expect(result.secrets).toEqual([]);
    expect(result.services).toEqual([]);
  });

  it('handles multiple resources of same kind', () => {
    const resources: K8sResource[] = [
      {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        name: 'config-1',
        data: { a: '1' },
      },
      {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        name: 'config-2',
        data: { b: '2' },
      },
    ];

    const result = categorizeResources(resources);

    expect(result.configMaps).toHaveLength(2);
    expect(result.configMaps.map((c) => c.name)).toEqual(['config-1', 'config-2']);
  });
});

// ============================================================
// parseContainerImage
// ============================================================

describe('parseContainerImage', () => {
  describe('tag-based images', () => {
    it('parses simple image:tag format', () => {
      const result = parseContainerImage('main', 'nginx:v1.2.3');

      expect(result.containerName).toBe('main');
      expect(result.image).toBe('nginx:v1.2.3');
      expect(result.repository).toBe('nginx');
      expect(result.tag).toBe('v1.2.3');
      expect(result.digest).toBeUndefined();
      expect(result.isTagBased).toBe(true);
      expect(result.isCommitSha).toBe(false);
    });

    it('parses image with registry and tag', () => {
      const result = parseContainerImage('main', 'gcr.io/my-project/my-app:v2.0.0');

      expect(result.registry).toBe('gcr.io');
      expect(result.repository).toBe('my-project/my-app');
      expect(result.tag).toBe('v2.0.0');
      expect(result.isTagBased).toBe(true);
      expect(result.isCommitSha).toBe(false);
    });

    it('parses image with port in registry', () => {
      const result = parseContainerImage('main', 'localhost:5000/my-app:latest');

      expect(result.registry).toBe('localhost:5000');
      expect(result.repository).toBe('my-app');
      expect(result.tag).toBe('latest');
      expect(result.isTagBased).toBe(true);
    });

    it('parses semantic version tags', () => {
      const result = parseContainerImage('main', 'app:1.0.0-rc.1');

      expect(result.tag).toBe('1.0.0-rc.1');
      expect(result.isTagBased).toBe(true);
      expect(result.isCommitSha).toBe(false);
    });

    it('defaults to "latest" when no tag specified', () => {
      const result = parseContainerImage('main', 'nginx');

      expect(result.tag).toBe('latest');
      expect(result.isTagBased).toBe(true);
    });

    it('handles docker.io library images', () => {
      const result = parseContainerImage('main', 'library/nginx:alpine');

      expect(result.repository).toBe('library/nginx');
      expect(result.tag).toBe('alpine');
      expect(result.isTagBased).toBe(true);
    });
  });

  describe('commit SHA-based images', () => {
    it('detects 40-char commit SHA as tag', () => {
      const result = parseContainerImage('main', 'my-app:abc123def456789012345678901234567890abcd');

      expect(result.tag).toBe('abc123def456789012345678901234567890abcd');
      expect(result.isCommitSha).toBe(true);
      expect(result.isTagBased).toBe(false);
    });

    it('detects 7-char short SHA as tag', () => {
      const result = parseContainerImage('main', 'my-app:abc123d');

      expect(result.tag).toBe('abc123d');
      expect(result.isCommitSha).toBe(true);
      expect(result.isTagBased).toBe(false);
    });

    it('detects 8-char short SHA as tag', () => {
      const result = parseContainerImage('main', 'gcr.io/project/app:a1b2c3d4');

      expect(result.tag).toBe('a1b2c3d4');
      expect(result.isCommitSha).toBe(true);
      expect(result.isTagBased).toBe(false);
    });

    it('detects 10-char short SHA as tag', () => {
      const result = parseContainerImage('main', 'my-app:1234567890');

      expect(result.tag).toBe('1234567890');
      expect(result.isCommitSha).toBe(true);
      expect(result.isTagBased).toBe(false);
    });
  });

  describe('digest-based images', () => {
    it('parses image with sha256 digest', () => {
      const result = parseContainerImage('main', 'nginx@sha256:abc123def456');

      expect(result.repository).toBe('nginx');
      expect(result.tag).toBeUndefined();
      expect(result.digest).toBe('sha256:abc123def456');
      expect(result.isTagBased).toBe(false);
      expect(result.isCommitSha).toBe(false);
    });

    it('parses image with registry and digest', () => {
      const result = parseContainerImage('main', 'gcr.io/project/app@sha256:abc123');

      expect(result.registry).toBe('gcr.io');
      expect(result.repository).toBe('project/app');
      expect(result.digest).toBe('sha256:abc123');
      expect(result.isTagBased).toBe(false);
    });
  });

  describe('edge cases', () => {
    it('handles whitespace in image string', () => {
      const result = parseContainerImage('main', '  nginx:v1.0.0  ');

      expect(result.image).toBe('nginx:v1.0.0');
      expect(result.tag).toBe('v1.0.0');
    });

    it('handles deeply nested registry paths', () => {
      const result = parseContainerImage('main', 'registry.example.com/org/team/app:v1');

      expect(result.registry).toBe('registry.example.com');
      expect(result.repository).toBe('org/team/app');
      expect(result.tag).toBe('v1');
    });

    it('does not confuse tag with port', () => {
      const result = parseContainerImage('main', 'registry.io:5000/app');

      expect(result.registry).toBe('registry.io:5000');
      expect(result.repository).toBe('app');
      expect(result.tag).toBe('latest');
    });
  });
});

// ============================================================
// parseWorkload - container resource extraction
// ============================================================

describe('parseWorkload - container resources', () => {
  it('extracts resource requests and limits from container', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                image: 'nginx:latest',
                resources: {
                  requests: {
                    cpu: '100m',
                    memory: '128Mi',
                  },
                  limits: {
                    cpu: '200m',
                    memory: '256Mi',
                  },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources).toHaveLength(1);
    expect(workload?.containerResources[0]).toEqual({
      containerName: 'main',
      requests: { cpu: '100m', memory: '128Mi' },
      limits: { cpu: '200m', memory: '256Mi' },
    });
  });

  it('extracts resources from multiple containers', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                resources: {
                  requests: { cpu: '500m', memory: '512Mi' },
                },
              },
              {
                name: 'sidecar',
                resources: {
                  requests: { cpu: '100m', memory: '128Mi' },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources).toHaveLength(2);
    expect(workload?.containerResources[0].containerName).toBe('main');
    expect(workload?.containerResources[0].requests?.cpu).toBe('500m');
    expect(workload?.containerResources[1].containerName).toBe('sidecar');
    expect(workload?.containerResources[1].requests?.cpu).toBe('100m');
  });

  it('handles container with only requests (no limits)', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                resources: {
                  requests: { cpu: '100m', memory: '128Mi' },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources[0].requests).toEqual({
      cpu: '100m',
      memory: '128Mi',
    });
    expect(workload?.containerResources[0].limits).toBeUndefined();
  });

  it('handles container with only limits (no requests)', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                resources: {
                  limits: { cpu: '200m', memory: '256Mi' },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources[0].requests).toBeUndefined();
    expect(workload?.containerResources[0].limits).toEqual({
      cpu: '200m',
      memory: '256Mi',
    });
  });

  it('handles container with partial resources (only cpu)', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                resources: {
                  requests: { cpu: '100m' },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources[0].requests?.cpu).toBe('100m');
    expect(workload?.containerResources[0].requests?.memory).toBeUndefined();
  });

  it('handles container with no resources field', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                image: 'nginx:latest',
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources).toHaveLength(1);
    expect(workload?.containerResources[0].containerName).toBe('main');
    expect(workload?.containerResources[0].requests).toBeUndefined();
    expect(workload?.containerResources[0].limits).toBeUndefined();
  });

  it('handles empty resources object', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                resources: {},
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources[0].requests).toBeUndefined();
    expect(workload?.containerResources[0].limits).toBeUndefined();
  });

  it('extracts resources from initContainers', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [{ name: 'main' }],
            initContainers: [
              {
                name: 'init',
                resources: {
                  requests: { cpu: '50m', memory: '64Mi' },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerResources).toHaveLength(2);
    const initResources = workload?.containerResources.find(c => c.containerName === 'init');
    expect(initResources?.requests?.cpu).toBe('50m');
  });

  it('handles Rollout with resources', () => {
    const resource: K8sResource = {
      apiVersion: 'argoproj.io/v1alpha1',
      kind: 'Rollout',
      name: 'my-rollout',
      spec: {
        template: {
          spec: {
            containers: [
              {
                name: 'main',
                resources: {
                  requests: { cpu: '1', memory: '1Gi' },
                  limits: { cpu: '2', memory: '2Gi' },
                },
              },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.kind).toBe('Rollout');
    expect(workload?.containerResources[0].requests).toEqual({
      cpu: '1',
      memory: '1Gi',
    });
  });
});

// ============================================================
// parseWorkload - container image extraction
// ============================================================

describe('parseWorkload - container images', () => {
  it('extracts container images from Deployment', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              { name: 'main', image: 'my-app:v1.0.0' },
              { name: 'sidecar', image: 'envoy:abc123d' },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerImages).toHaveLength(2);
    expect(workload?.containerImages[0]).toMatchObject({
      containerName: 'main',
      image: 'my-app:v1.0.0',
      isTagBased: true,
    });
    expect(workload?.containerImages[1]).toMatchObject({
      containerName: 'sidecar',
      image: 'envoy:abc123d',
      isCommitSha: true,
    });
  });

  it('extracts container images from Rollout', () => {
    const resource: K8sResource = {
      apiVersion: 'argoproj.io/v1alpha1',
      kind: 'Rollout',
      name: 'my-rollout',
      spec: {
        template: {
          spec: {
            containers: [
              { name: 'main', image: 'gcr.io/proj/app:v2.0.0' },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerImages).toHaveLength(1);
    expect(workload?.containerImages[0]).toMatchObject({
      containerName: 'main',
      registry: 'gcr.io',
      repository: 'proj/app',
      tag: 'v2.0.0',
      isTagBased: true,
    });
  });

  it('handles containers without image field', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              { name: 'main' }, // no image field
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerImages).toHaveLength(0);
    expect(workload?.containerNames).toContain('main');
  });

  it('extracts images from initContainers', () => {
    const resource: K8sResource = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'my-deployment',
      spec: {
        template: {
          spec: {
            containers: [
              { name: 'main', image: 'app:v1' },
            ],
            initContainers: [
              { name: 'init', image: 'busybox:latest' },
            ],
          },
        },
      },
    };

    const workload = parseWorkload(resource);

    expect(workload?.containerImages).toHaveLength(2);
    expect(workload?.containerImages.map((c) => c.containerName)).toEqual(['main', 'init']);
  });
});
