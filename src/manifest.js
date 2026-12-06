/**
 * ==============================================================================
 * 📜 ISS-ENTERPRISE: GOVERNANCE AS CODE & ISS-STNG CONTRACT ENGINE
 * ==============================================================================
 * Manages `.agents/governance.manifest.json` as the single source of truth
 * linking discovery (advisor), scaffolding (generator), execution (STNG hooks),
 * updates (updater), and verification (iss doctor).
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MANIFEST_SCHEMA_VERSION = '1.0';
export const STNG_CONTRACT_VERSION = '1.0.0';
export const STNG_PROTOCOL_VERSION = '2.0.0';

/**
 * Computes a deterministic SHA-256 hex digest of a string or buffer.
 * @param {string | Buffer} content
 * @returns {string}
 */
export function computeSha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

/** @param {string} v @returns {[number, number, number]} */
function parseMajorMinorPatch(v = '0.0.0') {
  const parts = String(v || '0.0.0').replace(/^v/i, '').split(/[-+]/)[0].split('.');
  return [
    parseInt(parts[0] || '0', 10) || 0,
    parseInt(parts[1] || '0', 10) || 0,
    parseInt(parts[2] || '0', 10) || 0
  ];
}

/**
 * Reads `.agents/governance.manifest.json` from targetDir if present and valid JSON.
 * @param {string} rootDir
 * @returns {import('../types/index.d.ts').GovernanceManifest | null}
 */
export function readGovernanceManifest(rootDir) {
  const manifestPath = path.join(path.resolve(rootDir), '.agents', 'governance.manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { /* fallback: corrupted manifest treated as absent */
    return null;
  }
}

/**
 * Builds cold review manifest policy subsection.
 * @param {Partial<import('../types/index.d.ts').FleetConfig>} fleetPlan
 * @param {boolean} fallbackUsed
 */
function buildColdReviewSection(fleetPlan, fallbackUsed) {
  const cold = fleetPlan.budgetingDirectives?.coldReviewPolicy;
  return {
    dominantProvider: fleetPlan.dominantProvider || 'anthropic',
    fallbackUsed,
    coldReview: {
      enabled: true,
      crossModelPreferred: true,
      crossModelActive: Boolean(cold?.crossModelActive),
      zeroContext: true,
      readOnly: true,
      authorProvider: cold?.authorProvider || fleetPlan.dominantProvider || 'anthropic',
      reviewerProvider: cold?.reviewerProvider || fleetPlan.dominantProvider || 'anthropic',
      criticModel: cold?.criticModel || fleetPlan.officerRoster?.['Meta-Critic Evaluator']?.model || 'unknown',
      paraphraseModel: cold?.paraphraseModel || fleetPlan.officerRoster?.['Test Automation Runner']?.model || 'unknown'
    }
  };
}

/**
 * Builds a canonical GovernanceManifest v1.0 object.
 * @param {{
 *   ctx: import('../types/index.d.ts').ProjectContext,
 *   profile?: Partial<import('../types/index.d.ts').ProjectProfile>,
 *   fleetPlan?: Partial<import('../types/index.d.ts').FleetConfig>,
 *   issVersion?: string,
 *   hookChecksums?: Record<string, string>,
 *   managedFiles?: Record<string, import('../types/index.d.ts').ManagedFileEntry>,
 *   skillsRegistry?: Record<string, import('../types/index.d.ts').SkillProvenanceEntry>,
 *   fallbackUsed?: boolean,
 *   rulePacks?: string[],
 *   disabledRules?: string[]
 * }} params
 * @returns {import('../types/index.d.ts').GovernanceManifest}
 */
export function buildGovernanceManifest(params) {
  const {
    ctx,
    profile = {},
    fleetPlan = {},
    issVersion = '2.6.0',
    hookChecksums = {},
    managedFiles = {},
    skillsRegistry = {},
    fallbackUsed = false,
    rulePacks = ['core', 'security', 'kiss', 'legal', 'appstore', 'ui-slop'],
    disabledRules = []
  } = params;

  const hasUiSurface = Boolean(!ctx.isHeadless || ctx.hasMobileApp);

  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    contract: {
      name: 'iss-stng-governance',
      version: STNG_CONTRACT_VERSION,
      issVersion,
      stngRuntime: {
        engine: 'stng-governance-core',
        protocolVersion: STNG_PROTOCOL_VERSION,
        minCompatibleVersion: STNG_PROTOCOL_VERSION,
        deployedVersion: issVersion,
        hookChecksums
      }
    },
    project: {
      name: ctx.projectName,
      archetype: ctx.archetype,
      lifecycle: ctx.lifecycle,
      domain: ctx.domain,
      summary: ctx.summary,
      invariants: ctx.invariants,
      nonGoals: ctx.nonGoals,
      architecturePattern: ctx.architecturePattern,
      fileDistribution: ctx.distribution,
      interviewCompleted: ctx.interviewCompleted
    },
    stack: {
      stylingStrategy: ctx.styling,
      allowTailwind: ctx.allowTailwind,
      isMonorepo: ctx.isMonorepo,
      isHeadless: ctx.isHeadless,
      hasMobileApp: ctx.hasMobileApp,
      hasUiSurface,
      codingStyles: ctx.codingStyles,
      inventory: Array.isArray(profile.techInventory) ? profile.techInventory : []
    },
    verification: ctx.commands,
    governance: {
      theme: ctx.theme,
      rigidity: ctx.rigidity,
      autoUpdate: true,
      rulePacks,
      disabledRules,
      security: {
        shellGuard: ctx.rigidity,
        skillScanning: 'enabled',
        secretScanning: 'enabled',
        semgrep: 'configured'
      }
    },
    agents: buildColdReviewSection(fleetPlan, fallbackUsed),
    managedFiles,
    skillsRegistry
  };
}

/**
 * Validates structural integrity of a GovernanceManifest object.
 * @param {Partial<import('../types/index.d.ts').GovernanceManifest> | null} manifest
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validateGovernanceManifest(manifest) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['Missing or non-object governance manifest.'], warnings };
  }

  if (manifest.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    errors.push(`Unsupported manifest schemaVersion '${manifest.schemaVersion || 'none'}' (expected '${MANIFEST_SCHEMA_VERSION}').`);
  }
  if (!manifest.contract || !manifest.contract.stngRuntime) {
    errors.push('Manifest missing contract.stngRuntime section.');
  }
  if (!manifest.project || !manifest.project.name || !manifest.project.archetype) {
    errors.push('Manifest missing required project metadata (name, archetype).');
  }
  if (!manifest.stack || typeof manifest.stack.allowTailwind !== 'boolean') {
    errors.push('Manifest missing stack.allowTailwind boolean.');
  }
  if (!manifest.governance || !manifest.governance.rigidity) {
    errors.push('Manifest missing governance.rigidity.');
  }
  if (!manifest.verification || !manifest.verification.testCommand) {
    warnings.push('Manifest missing verification.testCommand.');
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Verifies ISS-STNG contract compatibility and detects checksum drift on deployed hooks.
 * @param {string} rootDir
 * @param {import('../types/index.d.ts').GovernanceManifest | null} localManifest
 * @param {Record<string, any> | null} [upstreamHooksConfig]
 * @returns {import('../types/index.d.ts').ContractCompatibilityResult}
 */
export function checkStngContractCompatibility(rootDir, localManifest, upstreamHooksConfig = null) {
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const driftedHooks = [];

  if (!localManifest) {
    return { compatible: true, warnings: ['No governance.manifest.json present (legacy mode).'], driftedHooks };
  }

  const localContractVer = localManifest.contract?.version || STNG_CONTRACT_VERSION;
  const upstreamContractVer = upstreamHooksConfig?.contractVersion || STNG_CONTRACT_VERSION;
  const [localMaj] = parseMajorMinorPatch(localContractVer);
  const [upMaj] = parseMajorMinorPatch(upstreamContractVer);

  if (upMaj > localMaj) {
    return {
      compatible: false,
      reason: `Breaking ISS-STNG contract major bump (${localContractVer} -> ${upstreamContractVer}). Run 'iss init --reconfigure' to migrate.`,
      warnings,
      driftedHooks
    };
  }

  const hookChecksums = localManifest.contract?.stngRuntime?.hookChecksums || {};
  for (const [hookName, expectedHash] of Object.entries(hookChecksums)) {
    const hookPath = path.join(path.resolve(rootDir), '.agents', 'hooks', hookName);
    if (!fs.existsSync(hookPath)) {
      warnings.push(`Deployed hook '${hookName}' listed in manifest contract is missing on disk.`);
      continue;
    }
    try {
      const actualHash = computeSha256(fs.readFileSync(hookPath));
      if (actualHash !== expectedHash) {
        driftedHooks.push(hookName);
        warnings.push(`Hook '${hookName}' differs from manifest SHA-256 checksum (local edit or unrecorded update).`);
      }
    } catch { /* fallback: unreadable hook file */ }
  }

  return { compatible: true, warnings, driftedHooks };
}

/**
 * Synthesizes a GovernanceManifest from legacy `.agents/project-context.json` + `.agents/framework-lock.json`.
 * @param {string} rootDir
 * @returns {import('../types/index.d.ts').GovernanceManifest | null}
 */
export function migrateLegacyStateToManifest(rootDir) {
  const root = path.resolve(rootDir);
  const existing = readGovernanceManifest(root);
  if (existing) return existing;

  const ctxPath = path.join(root, '.agents', 'project-context.json');
  if (!fs.existsSync(ctxPath)) return null;

  try {
    const ctxJson = JSON.parse(fs.readFileSync(ctxPath, 'utf-8'));
    let lockVer = '2.4.0';
    const lockPath = path.join(root, '.agents', 'framework-lock.json');
    if (fs.existsSync(lockPath)) {
      try {
        lockVer = JSON.parse(fs.readFileSync(lockPath, 'utf-8')).version || lockVer;
      } catch { /* fallback: invalid lock json */ }
    }

    const styling = String(ctxJson.stylingStrategy || 'MIXED_CSS_TAILWIND');
    const allowTailwind = /tailwind|mixed|nativewind/i.test(styling);
    /** @type {import('../types/index.d.ts').ProjectContext} */
    const ctx = {
      projectName: ctxJson.projectName || path.basename(root),
      archetype: ctxJson.archetype || 'ADAPTIVE',
      lifecycle: ctxJson.lifecycle || 'Active',
      styling,
      distribution: ctxJson.fileDistribution || 'Modular Standard',
      allowTailwind,
      theme: ctxJson.theme || 'standard',
      rigidity: ctxJson.shieldRigidity || 'standard',
      commands: ctxJson.verificationCommands || {
        language: 'javascript',
        testCommand: 'pnpm test',
        lintCommand: 'pnpm run lint',
        buildCommand: 'pnpm run build'
      },
      isMonorepo: ctxJson.archetype === 'FULLSTACK_MONOREPO',
      isHeadless: ctxJson.archetype === 'DATA_PIPELINE_RAG' || ctxJson.archetype === 'BACKEND_API_ONLY',
      hasMobileApp: Boolean(ctxJson.hasMobileApp),
      interviewCompleted: Boolean(ctxJson.interviewCompleted),
      domain: ctxJson.domain || 'General Software',
      summary: ctxJson.summary || 'Migrated project context',
      invariants: ctxJson.invariants || 'KISS simplicity',
      nonGoals: ctxJson.nonGoals || 'Avoid speculative abstractions',
      architecturePattern: ctxJson.architecturePattern || 'Modular Clean',
      codingStyles: ctxJson.codingStyles || 'Standard',
      customInvestigations: ctxJson.customInvestigations || {}
    };

    const hooksDir = path.join(root, '.agents', 'hooks');
    /** @type {Record<string, string>} */
    const hookChecksums = {};
    if (fs.existsSync(hooksDir)) {
      for (const f of fs.readdirSync(hooksDir)) {
        if (f.endsWith('.js')) {
          hookChecksums[f] = computeSha256(fs.readFileSync(path.join(hooksDir, f)));
        }
      }
    }

    return buildGovernanceManifest({ ctx, issVersion: lockVer, hookChecksums });
  } catch { /* fallback: unreadable legacy context */
    return null;
  }
}
