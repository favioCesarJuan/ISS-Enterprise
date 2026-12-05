/**
 * ==============================================================================
 * 🤖 ISS-ENTERPRISE: MULTI-MODEL & MIXED-FLEET ORCHESTRATOR
 * ==============================================================================
 * Manages heterogeneous fleets (Claude, DeepSeek, Qwen, Gemini, OpenAI, Ollama).
 * Loads decoupled model registry from config/model-registry.json (+ local cache
 * and project overrides) and distinguishes CONFIGURED vs RECOMMENDED providers.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBinaryOnPath } from '../.agents/hooks/policy-loader.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLED_REGISTRY_PATH = path.join(PACKAGE_ROOT, 'config', 'model-registry.json');

/** @param {string} filePath @returns {Record<string, any> | null} */
function readJsonSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { /* fallback: unreadable or invalid JSON registry */
    return null;
  }
}

/**
 * Loads the model registry from bundled config, optional local cache, and project override.
 * @param {{ rootDir?: string }} [options]
 * @returns {{
 *   schemaVersion: string,
 *   updatedAt: string,
 *   source: string,
 *   providers: Record<string, { name: string, envKey: string, altEnvKeys?: string[] }>,
 *   defaultsByProvider: Record<string, string[]>,
 *   models: Record<string, import('../types/index.d.ts').ModelMetadata>
 * }}
 */
export function loadModelRegistry(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : process.cwd();
  const bundled = readJsonSafe(BUNDLED_REGISTRY_PATH) || {};
  const cache = readJsonSafe(path.join(rootDir, '.agents', '.model-registry-cache.json'));
  const localOverride = readJsonSafe(path.join(rootDir, '.agents', 'model-registry.local.json'));

  const source = localOverride
    ? '.agents/model-registry.local.json'
    : cache
      ? '.agents/.model-registry-cache.json'
      : 'config/model-registry.json';

  return {
    schemaVersion: String(localOverride?.schemaVersion || cache?.schemaVersion || bundled.schemaVersion || '1.0'),
    updatedAt: String(localOverride?.updatedAt || cache?.updatedAt || bundled.updatedAt || '2026-12-04'),
    source,
    providers: { ...(bundled.providers || {}), ...(cache?.providers || {}), ...(localOverride?.providers || {}) },
    defaultsByProvider: { ...(bundled.defaultsByProvider || {}), ...(cache?.defaultsByProvider || {}), ...(localOverride?.defaultsByProvider || {}) },
    models: { ...(bundled.models || {}), ...(cache?.models || {}), ...(localOverride?.models || {}) }
  };
}

const INITIAL_REGISTRY = loadModelRegistry();

/** @type {Record<string, import('../types/index.d.ts').ModelMetadata>} */
export const MODEL_REGISTRY = INITIAL_REGISTRY.models;

export const PROVIDER_REGISTRY = INITIAL_REGISTRY.providers;

/**
 * Detects available model fleet honestly based on environment keys and local setups.
 * Distinguishes configuredProviders (with real API keys) from recommendedProviders (fallback).
 * @param {{ rootDir?: string }} [options]
 * @returns {import('../types/index.d.ts').FleetProfile}
 */
export function detectAvailableFleet(options = {}) {
  const reg = loadModelRegistry(options);
  /** @type {string[]} */
  const configuredProviders = [];
  /** @type {Record<string, import('../types/index.d.ts').ProviderStateEntry>} */
  const providerStates = {};

  const hasLocalRunner = Boolean(process.env.OLLAMA_HOST || findBinaryOnPath('ollama'));

  const checkEnv = (/** @type {string[]} */ keys) => keys.some(k => Boolean(process.env[k] && String(process.env[k]).trim()));

  const envMap = [
    { key: 'google', alias: 'gemini', envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], primaryKey: 'GEMINI_API_KEY' },
    { key: 'anthropic', alias: 'anthropic', envKeys: ['ANTHROPIC_API_KEY'], primaryKey: 'ANTHROPIC_API_KEY' },
    { key: 'openai', alias: 'openai', envKeys: ['OPENAI_API_KEY'], primaryKey: 'OPENAI_API_KEY' },
    { key: 'deepseek', alias: 'deepseek', envKeys: ['DEEPSEEK_API_KEY'], primaryKey: 'DEEPSEEK_API_KEY' },
    { key: 'qwen', alias: 'qwen', envKeys: ['DASHSCOPE_API_KEY'], primaryKey: 'DASHSCOPE_API_KEY' }
  ];

  for (const item of envMap) {
    const hasKey = checkEnv(item.envKeys);
    const isLocalQwen = item.key === 'qwen' && hasLocalRunner;
    if (hasKey || isLocalQwen) configuredProviders.push(item.alias);

    /** @type {import('../types/index.d.ts').ProviderAvailabilityStatus} */
    const status = hasKey ? 'CONFIGURED' : isLocalQwen ? 'DETECTED_LOCAL' : 'UNCONFIGURED';
    providerStates[item.key] = {
      status,
      envKey: item.primaryKey,
      validationStatus: 'UNVERIFIED',
      availableModels: reg.defaultsByProvider[item.key] || []
    };
  }

  const fallbackUsed = configuredProviders.length === 0;
  const recommendedProviders = ['gemini', 'anthropic', 'deepseek', 'qwen'];
  const detectedProviders = fallbackUsed ? [...recommendedProviders] : [...configuredProviders];

  return {
    detectedProviders,
    configuredProviders,
    recommendedProviders,
    fallbackUsed,
    hasLocalRunner,
    providerStates,
    registryVersion: reg.updatedAt,
    registrySource: reg.source
  };
}

/**
 * Optionally probes a local Ollama endpoint (opt-in only, 2s timeout).
 * @param {string} [host]
 * @returns {Promise<{ reachable: boolean, models: string[], error?: string }>}
 */
export async function verifyLocalOllamaAvailability(host = process.env.OLLAMA_HOST || 'http://localhost:11434') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`${host.replace(/\/+$/, '')}/api/tags`, { signal: controller.signal });
    if (!res.ok) return { reachable: false, models: [], error: `HTTP ${res.status}` };
    const data = /** @type {{ models?: Array<{ name?: string }> }} */ (await res.json());
    const models = Array.isArray(data.models) ? data.models.map(m => String(m.name || '')).filter(Boolean) : [];
    return { reachable: true, models };
  } catch (err) {
    return { reachable: false, models: [], error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalizes provider aliases to canonical MODEL_REGISTRY provider keys.
 * @param {string} provider
 * @returns {string}
 */
function normalizeProvider(provider = '') {
  const p = String(provider).toLowerCase().trim();
  if (p === 'claude' || p === 'anthropic') return 'anthropic';
  if (p === 'gemini' || p === 'google') return 'google';
  if (p === 'ollama' || p === 'qwen' || p === 'local_ollama') return 'qwen';
  if (p === 'openai' || p === 'gpt') return 'openai';
  if (p === 'deepseek') return 'deepseek';
  return p || 'anthropic';
}

/**
 * Selects a distinct cross-model reviewer for Zero-Context Cold Review when
 * multiple providers are available, mitigating same-model self-confirmation bias.
 * @param {string[]} availableModels
 * @param {string} authorProvider
 * @param {string[]} detectedProviders
 * @param {string} fallbackModel
 * @returns {{ model: string, crossModel: boolean, provider: string }}
 */
function selectCrossModelReviewer(availableModels = [], authorProvider = 'anthropic', detectedProviders = [], fallbackModel = 'claude-3-7-sonnet') {
  const fromAvailable =
    availableModels.find(m => MODEL_REGISTRY[m] && MODEL_REGISTRY[m].provider !== authorProvider && MODEL_REGISTRY[m].tier === 'HIGH_REASONING') ||
    availableModels.find(m => MODEL_REGISTRY[m] && MODEL_REGISTRY[m].provider !== authorProvider && MODEL_REGISTRY[m].tier === 'BALANCED');

  if (fromAvailable) {
    return { model: fromAvailable, crossModel: true, provider: MODEL_REGISTRY[fromAvailable].provider };
  }

  for (const rawProv of detectedProviders) {
    const prov = normalizeProvider(rawProv);
    if (prov && prov !== authorProvider) {
      const candidate = getDefaultFleetForProvider(prov)[0];
      if (candidate) {
        return { model: candidate, crossModel: true, provider: MODEL_REGISTRY[candidate]?.provider || prov };
      }
    }
  }

  return { model: fallbackModel, crossModel: false, provider: authorProvider };
}

/**
 * Recommends optimal role assignment based on user's available fleet.
 * @param {string[]} [availableModels] List of model IDs available to user
 * @param {string} [dominantProvider] Preferred or detected provider
 * @param {{ detectedProviders?: string[] }} [options] Optional routing overrides
 * @returns {import('../types/index.d.ts').FleetConfig} Role-to-model mapping with context budgeting rules
 */
export function allocateFleet(availableModels = [], dominantProvider = 'anthropic', options = {}) {
  const models = availableModels.length > 0 ? availableModels : getDefaultFleetForProvider(dominantProvider);
  const highReasoningModel = models.find(m => MODEL_REGISTRY[m]?.tier === 'HIGH_REASONING') || models[0] || 'claude-3-7-sonnet';
  const fastEconomyModel = models.find(m => MODEL_REGISTRY[m]?.tier === 'FAST_ECONOMY') || models[models.length - 1] || 'claude-3-5-haiku';

  const authorProvider = MODEL_REGISTRY[highReasoningModel]?.provider || normalizeProvider(dominantProvider);
  const reviewer = selectCrossModelReviewer(models, authorProvider, options.detectedProviders || [], highReasoningModel);

  /** @type {Record<string, import('../types/index.d.ts').FleetModelAssignment>} */
  const officerRoster = {
    'Human / Product Owner': {
      nature: 'HUMAN', navalAlias: 'Captain', deck: 'BRIDGE', model: 'Human User',
      role: 'Strategic direction, requirements, executive sign-off'
    },
    'Lead AI Orchestrator': {
      nature: 'AI_AGENT', navalAlias: 'First Officer', deck: 'BRIDGE', model: highReasoningModel,
      contextBudget: getContextBudget(highReasoningModel),
      purpose: 'Lead AI orchestrator, task planning, subagent dispatch'
    },
    'Systems & Logic Analyst': {
      nature: 'AI_AGENT', navalAlias: 'Science & Logic Officer', deck: 'BRIDGE', model: highReasoningModel,
      contextBudget: getContextBudget(highReasoningModel),
      purpose: 'Formal logic, DDD, workspace DAG, mathematical algorithms'
    },
    'Architecture Lead': {
      nature: 'AI_AGENT', navalAlias: 'Chief Engineer', deck: 'BRIDGE', model: highReasoningModel,
      contextBudget: getContextBudget(highReasoningModel),
      purpose: 'Architecture lead, monorepo boundaries, CI/build pipelines'
    },
    'Security Guardrail': {
      nature: 'AI_AGENT', navalAlias: 'Security Officer', deck: 'BRIDGE', model: highReasoningModel,
      fallbackModel: fastEconomyModel, contextBudget: getContextBudget(highReasoningModel),
      purpose: 'Pre-tool shell/path guard, Semgrep SAST, skill security scanning'
    },
    'Design System & UX Enforcer': {
      nature: 'AI_AGENT', navalAlias: 'UX & Comms Officer', deck: 'BRIDGE', model: highReasoningModel,
      fallbackModel: fastEconomyModel, contextBudget: getContextBudget(highReasoningModel),
      purpose: 'Design system, CLI ergonomics, styling governance, WCAG AAA'
    },
    'Quality & Health Auditor': {
      nature: 'AI_AGENT', navalAlias: 'Chief Medical Officer', deck: 'BRIDGE', model: highReasoningModel,
      fallbackModel: fastEconomyModel, contextBudget: getContextBudget(highReasoningModel),
      purpose: 'Post-edit policy check, KISS/YAGNI/DRY/SOLID minimalism, anti-polling rules'
    },
    'Test Automation Runner': {
      nature: 'AI_AGENT', navalAlias: 'Lower-Deck Runner', deck: 'LOWER_DECK', model: fastEconomyModel,
      contextBudget: getContextBudget(fastEconomyModel),
      purpose: 'Stateless script execution, simulation & test runners (node --test/Vitest/Pytest)'
    },
    'Meta-Critic Evaluator': {
      nature: 'META_AGENT', navalAlias: 'Lower-Deck Evaluator', deck: 'LOWER_DECK', model: reviewer.model,
      paraphraseModel: fastEconomyModel, crossModel: reviewer.crossModel, authorProvider, reviewerProvider: reviewer.provider,
      isolationMode: 'ZERO_CONTEXT_READ_ONLY', contextBudget: getContextBudget(reviewer.model),
      purpose: 'Stateless zero-context cold review (Paraphraser, Critic, Verifier), bias detection, doc-to-code parity'
    }
  };

  return {
    dominantProvider,
    availableModels: models,
    officerRoster,
    budgetingDirectives: {
      enforceSmallContextQuarantine: true,
      maxSnippetLinesForSmallContext: 50,
      cognitiveLanguageProtocol: { enabled: true, reasoningCore: 'en', ioLanguage: 'auto_detect_mirror', zeroTheatricalFiller: true },
      coldReviewPolicy: {
        isolationMode: 'ZERO_CONTEXT_READ_ONLY',
        crossModelActive: reviewer.crossModel,
        authorProvider,
        reviewerProvider: reviewer.provider,
        paraphraseModel: fastEconomyModel,
        criticModel: reviewer.model,
        vitalLogicOnly: true
      }
    }
  };
}

/**
 * Allocates all governance roles using detected provider list.
 * @param {string[]} [providers]
 * @returns {import('../types/index.d.ts').FleetConfig}
 */
export function allocateCrewToFleet(providers = []) {
  const provider = providers[0] || 'anthropic';
  return allocateFleet([], provider, { detectedProviders: providers });
}

/** @param {string} modelId */
function getContextBudget(modelId) {
  const meta = MODEL_REGISTRY[modelId] || { context: 32768 };
  const isConstrained = meta.context <= 32768;
  return { maxTokens: meta.context, isConstrained, systemPromptBudget: isConstrained ? 800 : 4000, chunkLimitLines: isConstrained ? 50 : 250, quarantineInSubagent: isConstrained };
}

/** @param {string} provider @returns {string[]} */
function getDefaultFleetForProvider(provider) {
  switch (provider.toLowerCase()) {
    case 'anthropic':
    case 'claude':
      return ['claude-3-7-sonnet', 'claude-3-5-haiku'];
    case 'deepseek':
      return ['deepseek-r1', 'deepseek-v3'];
    case 'qwen':
    case 'ollama':
      return ['qwen2.5-coder-72b', 'qwen2.5-coder-7b'];
    case 'openai':
      return ['gpt-4o', 'gpt-4o-mini'];
    case 'google':
    case 'gemini':
    default:
      return ['gemini-2.5-pro', 'gemini-2.5-flash'];
  }
}

/** @param {Partial<import('../types/index.d.ts').FleetConfig>} [fleetPlan] @returns {string[]} */
function collectPlanModels(fleetPlan = {}) {
  const baseModels = fleetPlan.availableModels || fleetPlan.models || [];
  const criticModel = fleetPlan.officerRoster?.['Meta-Critic Evaluator']?.model;
  return criticModel && !baseModels.includes(criticModel) ? [...baseModels, criticModel] : baseModels;
}

/**
 * Emits .env.fleet.example content with the required API keys based on fleet allocation.
 * @param {Partial<import('../types/index.d.ts').FleetConfig>} [fleetPlan]
 * @returns {string}
 */
export function generateFleetEnvConfig(fleetPlan = {}) {
  const models = collectPlanModels(fleetPlan);
  const lines = [
    '# ==============================================================================',
    '# ISS-ENTERPRISE MULTI-MODEL FLEET CREDENTIALS & ENDPOINTS',
    '# ==============================================================================',
    '# Populate the credentials corresponding to your fleet allocation.',
    ''
  ];
  const hasAnthropic = models.some(m => m.includes('claude'));
  const hasDeepSeek = models.some(m => m.includes('deepseek'));
  const hasOpenAI = models.some(m => m.includes('gpt') || m.includes('o3'));
  const hasGemini = models.some(m => m.includes('gemini'));

  lines.push('# Primary Orchestration & High-Reasoning Providers');
  lines.push(`ANTHROPIC_API_KEY=${hasAnthropic ? 'sk-ant-api03-...' : ''}`);
  lines.push(`DEEPSEEK_API_KEY=${hasDeepSeek ? 'sk-...' : ''}`);
  lines.push(`GEMINI_API_KEY=${hasGemini ? 'AIzaSy...' : ''}`);
  lines.push(`OPENAI_API_KEY=${hasOpenAI ? 'sk-proj-...' : ''}`);
  lines.push('');
  lines.push('# Local Ollama Endpoint (for air-gapped / economy models)');
  lines.push('OLLAMA_HOST=http://localhost:11434');
  lines.push('');
  return lines.join('\n');
}

/**
 * Generates an automated shell script to pull local Ollama models assigned to the fleet.
 * @param {Partial<import('../types/index.d.ts').FleetConfig>} [fleetPlan]
 * @returns {string}
 */
export function generateOllamaPullScript(fleetPlan = {}) {
  const models = collectPlanModels(fleetPlan);
  /** @type {string[]} */
  const ollamaModels = [];
  for (const m of models) {
    if (m.includes('qwen2.5-coder-7b')) ollamaModels.push('qwen2.5-coder:7b');
    else if (m.includes('qwen2.5-coder-72b')) ollamaModels.push('qwen2.5-coder:32b');
    else if (m.includes('deepseek-r1') && !models.some(x => x.includes('claude'))) ollamaModels.push('deepseek-r1:8b');
  }
  if (ollamaModels.length === 0) ollamaModels.push('qwen2.5-coder:7b');
  const unique = Array.from(new Set(ollamaModels));

  return `#!/usr/bin/env bash
# ==============================================================================
# ISS-ENTERPRISE OLLAMA FLEET BOOTSTRAPPER
# ==============================================================================
set -e

echo "Pulling local models for ISS-Enterprise fleet..."

which ollama >/dev/null 2>&1 || {
  echo "Error: Ollama is not installed. Visit https://ollama.com to install."
  exit 1
}

${unique.map(m => `echo "Pulling ${m}..."\nollama pull ${m}`).join('\n\n')}

echo "All local fleet models are pulled and ready."
`;
}
