/**
 * ==============================================================================
 * 🧠 ISS-ENTERPRISE: ADVISOR HEURISTICS & LIFECYCLE GAP ENGINE
 * ==============================================================================
 * Heuristic knowledge base, stack verification inference, custom-tech analysis,
 * and repository lifecycle stage & gap recommendation engine.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';

export const PROJECT_LIFECYCLE = {
  GREENFIELD: 'greenfield',
  IN_CONSTRUCTION: 'construction',
  MAINTENANCE: 'maintenance'
};

/** @type {Record<string, Record<string, string>>} */
export const TECH_KNOWLEDGE_BASE = {
  bun: { runtime: 'Bun', packageManager: 'bun', linter: 'Biome or ESLint', typecheck: 'tsc --noEmit', recommendedArch: 'Modular Microservices or Clean Architecture', fileLayout: 'src/ (routes, services, domain)' },
  elysia: { framework: 'ElysiaJS', runtime: 'Bun', pattern: 'Type-safe fast REST/WebSocket server', linter: 'Biome', fileLayout: 'src/controllers, src/models, src/plugins' },
  fastapi: { language: 'Python', linter: 'Ruff + Black', typecheck: 'mypy --strict', recommendedArch: 'Hexagonal Architecture or Layered Domain', fileLayout: 'app/api, app/core, app/services, app/models, tests/' },
  rust: { language: 'Rust', packageManager: 'cargo', linter: 'cargo clippy', testRunner: 'cargo test', recommendedArch: 'Clean Architecture with Traits/Ports', fileLayout: 'src/domain, src/adapters, src/infrastructure, tests/' },
  go: { language: 'Go', packageManager: 'go mod', linter: 'golangci-lint', testRunner: 'go test ./...', recommendedArch: 'Hexagonal / Standard Go Project Layout', fileLayout: 'cmd/server, internal/core, internal/adapters, pkg/' },
  solidjs: { frontend: 'SolidJS', reactiveModel: 'Fine-grained Signals', styling: 'Tailwind or CSS Modules', fileLayout: 'src/components, src/stores, src/routes' },
  flutter: { framework: 'Flutter', language: 'Dart', recommendedArch: 'Clean Architecture con BLoC o Riverpod', fileLayout: 'lib/core, lib/features (data, domain, presentation), lib/widgets' },
  remix: { framework: 'Remix / React Router v7', recommendedArch: 'Flat Routes + Co-located Components', fileLayout: 'app/routes, app/components, app/services, app/styles' },
  nextjs: { framework: 'Next.js App Router', recommendedArch: 'Server Components + Client Leaves', fileLayout: 'app/(auth), app/(dashboard), components/ui, lib/, hooks/' },
  astro: { framework: 'Astro', recommendedArch: 'Islands Architecture & Atomic Design', fileLayout: 'src/components/atoms, src/components/molecules, src/components/organisms, src/layouts, src/pages, src/styles' },
  python: { language: 'Python', linter: 'Ruff + Black', typecheck: 'mypy --strict', testRunner: 'pytest', recommendedArch: 'Modular Domain or Data Pipeline', fileLayout: 'src/, tests/' },
  django: { framework: 'Django', language: 'Python', linter: 'Ruff + MyPy', testRunner: 'pytest', recommendedArch: 'Modular Apps with Service Layer', fileLayout: 'apps/, config/, tests/' },
  flask: { framework: 'Flask', language: 'Python', linter: 'Ruff + Black', testRunner: 'pytest', recommendedArch: 'Blueprints + Clean Services', fileLayout: 'app/routes, app/services, app/models, tests/' },
  typescript: { language: 'TypeScript', linter: 'Biome or ESLint + tsc', testRunner: 'pnpm test', recommendedArch: 'Modular Clean Architecture', fileLayout: 'src/, test/' },
  node: { runtime: 'Node.js', linter: 'Biome or ESLint', testRunner: 'node --test', recommendedArch: 'Zero-Dependency Modular CLI/Service', fileLayout: 'bin/, src/, test/' }
};

/**
 * Normalizes shield rigidity labels to 'standard' | 'strict' | 'fast-track'.
 * @param {string} [value]
 * @returns {import('../types/index.d.ts').RigidityLevel}
 */
export function resolveRigidityLevel(value = '') {
  const v = String(value || '').toLowerCase();
  if (/strict|estricto|parano/i.test(v)) return 'strict';
  if (/fast.?track|agil|ágil/i.test(v)) return 'fast-track';
  return 'standard';
}

/**
 * Infers language and verification commands (test, lint, build) from detected stack and interview answers.
 * @param {Partial<import('../types/index.d.ts').AdvisorAnswers> | Partial<import('../types/index.d.ts').ProjectProfile>} [profile]
 * @param {Partial<import('../types/index.d.ts').AdvisorAnswers> | Partial<import('../types/index.d.ts').ProjectProfile>} [answers]
 * @returns {import('../types/index.d.ts').VerificationCommands}
 */
export function inferVerificationCommands(profile = {}, answers = {}) {
  /** @type {Partial<import('../types/index.d.ts').TechStackFlags>} */
  const stack = profile.techStack || answers.techStack || {};
  const pAny = /** @type {Partial<import('../types/index.d.ts').AdvisorAnswers>} */ (profile);
  const aAny = /** @type {Partial<import('../types/index.d.ts').AdvisorAnswers>} */ (answers);
  const coding = String(aAny.coding_styles || pAny.coding_styles || '');
  const purpose = String(aAny.project_purpose || pAny.project_purpose || pAny.summary || '');
  const invConfigs = Object.entries(answers)
    .filter(([k, v]) => k.endsWith('_investigation') && Boolean(v && typeof v === 'object' && 'config' in v))
    .map(([, v]) => JSON.stringify(/** @type {{ config: unknown }} */ (v).config))
    .join(' ');
  const combined = `${coding} ${purpose} ${invConfigs}`;

  if (stack.hasPython || stack.hasFastApi || stack.hasDjango || stack.hasFlask || /\b(python|ruff|mypy|pytest|fastapi|django|flask)\b/i.test(combined)) {
    return { language: 'python', testCommand: 'pytest', lintCommand: 'ruff check .', buildCommand: 'python -m compileall .' };
  }
  if (stack.hasGo || /\b(golang|golangci-lint|go\s+fmt|go\s+test|go\s+mod)\b/i.test(combined) || /\bgo\b/i.test(purpose)) {
    return { language: 'go', testCommand: 'go test ./...', lintCommand: 'golangci-lint run', buildCommand: 'go build ./...' };
  }
  if (stack.hasRust || /\b(rust|cargo|clippy)\b/i.test(combined)) {
    return { language: 'rust', testCommand: 'cargo test', lintCommand: 'cargo clippy -- -D warnings', buildCommand: 'cargo build' };
  }
  if (stack.hasFlutter || /\b(flutter|dart)\b/i.test(combined)) {
    return { language: 'dart', testCommand: 'flutter test', lintCommand: 'dart analyze', buildCommand: 'flutter build' };
  }
  if (/\b(bun|elysia)\b/i.test(combined)) {
    return { language: 'javascript', testCommand: 'bun test', lintCommand: 'npx biome check .', buildCommand: 'bun run build' };
  }
  return {
    language: 'javascript',
    testCommand: 'pnpm test',
    lintCommand: (stack.hasBiome || /biome/i.test(coding)) ? 'npx biome check .' : 'pnpm run lint',
    buildCommand: 'pnpm run build'
  };
}

/**
 * Investigates an "Otra" / custom input dynamically.
 * @param {string} category
 * @param {string} [userInput]
 * @returns {import('../types/index.d.ts').CustomInvestigation}
 */
export function investigateCustomChoice(category, userInput = '') {
  const query = userInput.toLowerCase().trim();
  const matchedTech = Object.keys(TECH_KNOWLEDGE_BASE).find(key => query.includes(key));
  if (matchedTech) {
    return {
      query: userInput,
      recognized: true,
      category,
      matchedTech,
      recommendation: `Detected custom preference for ${matchedTech.toUpperCase()}. Optimal alignment inferred:`,
      config: TECH_KNOWLEDGE_BASE[matchedTech]
    };
  }
  return {
    query: userInput,
    recognized: false,
    category,
    recommendation: `Custom ${category} '${userInput}' adopted. Synthesizing universal zero-dependency governance:`,
    config: { customName: userInput, rules: [`Respect official conventions of ${userInput}`, 'Enforce modular boundaries and YAGNI'] }
  };
}

/**
 * Heuristically inspects a target directory to determine project maturity and lifecycle.
 * @param {string} [targetDir]
 * @returns {import('../types/index.d.ts').LifecycleDetection}
 */
export function detectProjectLifecycle(targetDir = process.cwd()) {
  const resolved = path.resolve(targetDir);
  /** @param {string} rel */
  const exists = (rel) => fs.existsSync(path.join(resolved, rel));
  const hasPkg = exists('package.json');
  const hasGit = exists('.git');

  let commitCount = 0;
  if (hasGit) {
    try {
      commitCount = parseInt(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: resolved, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 10) || 0;
    } catch { /* fallback: repo without commits yet */ }
  }
  /** @type {string[]} */
  let rootFiles = [];
  try {
    rootFiles = fs.readdirSync(resolved).filter(f => !f.startsWith('.git') && f !== 'node_modules');
  } catch { /* fallback: unreadable target directory */ }

  let inferredStage = PROJECT_LIFECYCLE.IN_CONSTRUCTION;
  if (rootFiles.length <= 3 && commitCount <= 2) inferredStage = PROJECT_LIFECYCLE.GREENFIELD;
  else if (commitCount > 50 || exists('CHANGELOG.md') || exists('dist') || exists('release.config.js')) inferredStage = PROJECT_LIFECYCLE.MAINTENANCE;

  return {
    inferredStage,
    commitCount,
    hasPkg,
    hasGit,
    gaps: {
      hasTests: exists('test') || exists('tests') || exists('vitest.config.ts') || exists('jest.config.js'),
      hasLinter: exists('eslint.config.js') || exists('.eslintrc.json') || exists('biome.json'),
      hasMcp: exists('.mcp/mcp-servers.config.json'),
      hasCrew: exists('.agents/roles') || exists('.agents/crew'),
      hasSemgrep: exists('.semgrep.yml') || exists('.agents/rules/semgrep-governance.yml'),
      hasGitHooks: exists('.git/hooks/pre-commit')
    }
  };
}

/**
 * Generates actionable gap recommendations based on lifecycle stage.
 * @param {string} stage
 * @param {Partial<import('../types/index.d.ts').LifecycleGaps>} gaps
 * @returns {import('../types/index.d.ts').LifecycleRecommendation[]}
 */
export function generateRecommendations(stage, gaps) {
  if (stage === PROJECT_LIFECYCLE.GREENFIELD) {
    return [
      { category: 'Arquitectura & Scaffolding', title: 'Scaffolding Greenfield con Atomic Design / Modular Clean', details: 'Ejecuta `iss new <name>` para forjar una estructura limpia con cero deuda técnica.' },
      { category: 'Linters & Type Safety', title: 'Biome o ESLint + TypeScript Strict', details: 'Configura formateo y análisis estático antes de comenzar la codificación.' },
      { category: 'Testing Framework', title: 'Node Native Test Runner o Vitest', details: 'Integra pruebas unitarias continuas con `pnpm test`.' }
    ];
  }
  if (stage === PROJECT_LIFECYCLE.IN_CONSTRUCTION) {
    /** @type {import('../types/index.d.ts').LifecycleRecommendation[]} */
    const recs = [{ category: 'Escudos de Desarrollo', title: 'Activar Escudo Perimetral de Seguridad (`iss apply`)', details: 'Despliega hooks de pre-commit y circuit breaker para proteger el código en construcción activa.' }];
    if (!gaps.hasMcp) recs.push({ category: 'Tríada MCP', title: 'Configurar Indispensable MCP Triad (`iss mcps`)', details: 'Agrega Context7, Codebase Memory y GitHub MCP para acelerar el desarrollo con IA.' });
    if (!gaps.hasTests) recs.push({ category: 'Testing', title: 'Incorporar Suite de Pruebas Automatizadas', details: 'Crea pruebas unitarias para módulos críticos en desarrollo.' });
    return recs;
  }
  return [
    { category: 'Auditoría & Hardening', title: 'Auditoría Periódica de Seguridad (`iss doctor`)', details: 'Verifica la integridad de los escudos, detecta desviaciones en hooks y audita dependencias.' },
    { category: 'Gobernanza de Skills', title: 'Compactar y Fusionar Habilidades (`iss skills compact`)', details: 'Optimiza el consumo de contexto consolidando skills dispersas en dominios canónicos.' },
    { category: 'SAST & Semgrep', title: 'Análisis Estático Continuo Semgrep', details: 'Previene regresiones, vulnerabilidades OWASP y polling destructivo en bases de código maduras.' }
  ];
}
