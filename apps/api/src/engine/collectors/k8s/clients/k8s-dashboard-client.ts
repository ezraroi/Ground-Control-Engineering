// apps/api/src/engine/collectors/k8s/clients/k8s-dashboard-client.ts
// Thin wrapper for Kubernetes Dashboard API

import { createLogger } from '../../../../lib/logger.js';

const logger = createLogger('k8s-dashboard-client');

/**
 * ConfigMap item from Dashboard API response
 */
export interface DashboardConfigMapItem {
  objectMeta: {
    name: string;
    namespace: string;
    annotations?: Record<string, string>;
    creationTimestamp: string;
    uid: string;
  };
  typeMeta: {
    kind: string;
  };
}

/**
 * Dashboard API response for ConfigMaps
 */
export interface DashboardConfigMapResponse {
  listMeta: {
    totalItems: number;
  };
  items: DashboardConfigMapItem[];
  errors: string[];
}

/**
 * Deployment item from Dashboard API response
 */
export interface DashboardDeploymentItem {
  objectMeta: {
    name: string;
    namespace: string;
    labels: Record<string, string>;
    annotations: Record<string, string>;
    creationTimestamp: string;
    uid: string;
  };
  typeMeta: {
    kind: string;
    scalable: boolean;
    restartable: boolean;
  };
  pods: {
    current: number;
    desired: number;
    running: number;
    pending: number;
    failed: number;
    succeeded: number;
    warnings: string[];
  };
  containerImages: string[];
  initContainerImages: string[] | null;
}

/**
 * Dashboard API response for Deployments
 */
export interface DashboardDeploymentResponse {
  listMeta: {
    totalItems: number;
  };
  cumulativeMetrics: unknown[];
  status: {
    running: number;
    pending: number;
    failed: number;
    succeeded: number;
    unknown: number;
    terminating: number;
  };
  deployments: DashboardDeploymentItem[];
  errors: string[];
}

/**
 * Error thrown when Dashboard API request fails
 */
export class K8sDashboardError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'K8sDashboardError';
  }
}

/**
 * Kubernetes Dashboard API client
 * Provides typed access to ConfigMaps and Deployments via Dashboard REST API
 */
export class K8sDashboardClient {
  private readonly baseUrl: string;
  private readonly timeout: number;

  constructor(baseUrl: string, timeout = 5000) {
    // Normalize URL - remove trailing slash
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeout = timeout;

    logger.debug({ baseUrl: this.baseUrl, timeout }, 'K8sDashboardClient initialized');
  }

  /**
   * List ConfigMaps in a namespace
   */
  async listConfigMaps(namespace: string): Promise<DashboardConfigMapResponse> {
    const url = `${this.baseUrl}/api/v1/configmap/${namespace}`;
    logger.debug({ namespace, url }, 'Listing ConfigMaps');

    try {
      const response = await this.fetch<DashboardConfigMapResponse>(url);

      logger.debug(
        { namespace, count: response.listMeta.totalItems },
        'ConfigMaps listed successfully'
      );

      return response;
    } catch (error) {
      logger.error({ error, namespace }, 'Failed to list ConfigMaps');
      throw error;
    }
  }

  /**
   * List Deployments in a namespace
   */
  async listDeployments(namespace: string): Promise<DashboardDeploymentResponse> {
    const url = `${this.baseUrl}/api/v1/deployment/${namespace}`;
    logger.debug({ namespace, url }, 'Listing Deployments');

    try {
      const response = await this.fetch<DashboardDeploymentResponse>(url);

      logger.debug(
        { namespace, count: response.listMeta.totalItems },
        'Deployments listed successfully'
      );

      return response;
    } catch (error) {
      logger.error({ error, namespace }, 'Failed to list Deployments');
      throw error;
    }
  }

  /**
   * Internal fetch with timeout and error handling
   */
  private async fetch<T>(url: string): Promise<T> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new K8sDashboardError(
          `Dashboard API returned ${response.status}: ${response.statusText}`,
          response.status
        );
      }

      const data = (await response.json()) as T;
      return data;
    } catch (error) {
      if (error instanceof K8sDashboardError) {
        throw error;
      }

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new K8sDashboardError(`Request timed out after ${this.timeout}ms`, undefined, error);
        }
        throw new K8sDashboardError(`Request failed: ${error.message}`, undefined, error);
      }

      throw new K8sDashboardError('Unknown error occurred');
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
