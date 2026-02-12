// apps/api/src/engine/bootstrap.ts
// Engine factory - creates a fully wired Orchestrator

import type { GroundControlConfig } from '../config/loader.js';
import { Orchestrator } from './core/orchestrator.js';
import { CollectorRegistry } from './registries/collector-registry.js';
import { CheckRegistry } from './registries/check-registry.js';
import { registerBuiltinCollectors } from './collectors/index.js';
import { registerBuiltinChecks } from './checks/index.js';
import { Enricher } from '../enrichment/enricher.js';
import { ScoringPolicyV1 } from '../enrichment/scoring-policy.js';
import { ProtocolMetadataResolver } from '../config/protocol-metadata-resolver.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('engine-bootstrap');

export interface Engine {
  orchestrator: Orchestrator;
  collectorRegistry: CollectorRegistry;
  checkRegistry: CheckRegistry;
  protocolMetadata: ProtocolMetadataResolver;
}

/**
 * Create a fully initialized engine with all collectors and checks registered
 * 
 * This is the single entry point for engine creation.
 * Follows OCP: registration happens here, Orchestrator stays immutable.
 */
export function createEngine(config: GroundControlConfig): Engine {
  const collectorRegistry = new CollectorRegistry();
  const checkRegistry = new CheckRegistry();

  // Register all built-in collectors
  registerBuiltinCollectors(collectorRegistry);
  logger.info({ collectors: collectorRegistry.getKeys() }, 'Registered collectors');

  // Register all built-in checks
  registerBuiltinChecks(checkRegistry);
  logger.info({ checks: checkRegistry.getIds() }, 'Registered checks');

  // Validate that all checks referenced in config exist
  const referencedCheckIds = config.rulepacks.flatMap(rp => rp.rules.map(r => r.checkId));
  const uniqueCheckIds = [...new Set(referencedCheckIds)];
  const validation = checkRegistry.validateConfig(uniqueCheckIds);
  
  if (!validation.valid) {
    logger.warn({ missingChecks: validation.missing }, 'Some checks referenced in config are not registered');
  }

  // Validate that all applicableWhen.contextKey values reference registered collectors
  // Note: This is a warning, not a hard failure, because collectors can be conditionally
  // registered (e.g., Datadog requires API keys, CI requires GitLab config).
  // A rulepack referencing an unregistered key will simply be NOT_APPLICABLE at scan-time.
  const registeredCollectorKeys = new Set(collectorRegistry.getKeys());
  const unknownContextKeys: { rulepackId: string; contextKey: string }[] = [];

  for (const rulepack of config.rulepacks) {
    if (rulepack.applicableWhen?.contextKey) {
      if (!registeredCollectorKeys.has(rulepack.applicableWhen.contextKey)) {
        unknownContextKeys.push({
          rulepackId: rulepack.id,
          contextKey: rulepack.applicableWhen.contextKey,
        });
      }
    }
  }

  if (unknownContextKeys.length > 0) {
    logger.warn(
      { unknownContextKeys, registeredKeys: collectorRegistry.getKeys() },
      'Some rulepacks reference applicableWhen.contextKey values not provided by any registered collector',
    );
  }

  // Create enrichment layer
  const enricher = new Enricher();
  const scoringPolicy = new ScoringPolicyV1(config.pillars);

  // Create orchestrator with all dependencies
  const orchestrator = new Orchestrator(
    collectorRegistry,
    checkRegistry,
    config,
    enricher,
    scoringPolicy,
  );

  // Build Flight Manual protocol metadata (static, resolved at bootstrap)
  const protocolMetadata = new ProtocolMetadataResolver(
    checkRegistry,
    config.rulepacks,
    config.pillars,
  );

  logger.info('Engine initialized');

  return {
    orchestrator,
    collectorRegistry,
    checkRegistry,
    protocolMetadata,
  };
}
