// apps/api/src/engine/checks/index.ts
// Check module exports and registration

import { CheckRegistry } from '../registries/check-registry.js';
import { FileExistenceCheck } from './common/file-existence.js';
import { ThresholdCheck } from './common/threshold.js';
import { AnyFileExistsCheck } from './common/any-file-exists.js';
import { FileContentMatchCheck } from './common/file-content-match.js';
import { CanaryDeploymentCheck } from './gitops/canary-deployment.js';
import { ConfigMapUsedCheck } from './gitops/configmap-used.js';
import { HpaConfiguredCheck } from './gitops/hpa-configured.js';
import { ImageTagBasedCheck } from './gitops/image-tag-based.js';
import { K8sRequestsConfiguredCheck } from './gitops/k8s-requests-configured.js';
import { ProbesConfiguredCheck } from './gitops/probes-configured.js';
import { RuntimeStabilityCheck } from './safety-net/runtime-stability.js';
import { ChangeStabilityCheck, DeploymentSpeedCheck } from './ci/index.js';
import { ResourceEfficiencyCheck } from './datadog/resource-efficiency.js';
import { ServiceDependenciesCheck } from './datadog/service-dependencies.js';

export * from './common/index.js';
export * from './gitops/index.js';
export * from './safety-net/index.js';
export * from './ci/index.js';
export * from './datadog/index.js';

/**
 * Register all built-in checks
 */
export function registerBuiltinChecks(registry: CheckRegistry): void {
  // Common checks
  registry.register(FileExistenceCheck);
  registry.register(ThresholdCheck);
  registry.register(AnyFileExistsCheck);
  registry.register(FileContentMatchCheck);

  // GitOps checks (K8s manifest analysis)
  registry.register(CanaryDeploymentCheck);
  registry.register(ConfigMapUsedCheck);
  registry.register(HpaConfiguredCheck);
  registry.register(ImageTagBasedCheck);
  registry.register(K8sRequestsConfiguredCheck);
  registry.register(ProbesConfiguredCheck);

  // Safety Net checks (runtime stability)
  registry.register(RuntimeStabilityCheck);

  // CI checks (pipeline performance and stability)
  registry.register(ChangeStabilityCheck);
  registry.register(DeploymentSpeedCheck);

  // Datadog checks (resource efficiency and service coupling)
  registry.register(ResourceEfficiencyCheck);
  registry.register(ServiceDependenciesCheck);
}
