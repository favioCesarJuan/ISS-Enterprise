/**
 * ==============================================================================
 * 🧠 ISS-ENTERPRISE: TAILORED INTERVIEW & LIFECYCLE ADVISOR
 * ==============================================================================
 * Formulates tailored context/domain interview questions and orchestrates the
 * interactive lifecycle diagnostic wizard (`iss advise`).
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import process from 'node:process';
import {
  PROJECT_LIFECYCLE,
  resolveRigidityLevel,
  inferVerificationCommands,
  investigateCustomChoice,
  detectProjectLifecycle,
  generateRecommendations
} from './advisor-heuristics.js';

export {
  PROJECT_LIFECYCLE,
  resolveRigidityLevel,
  inferVerificationCommands,
  investigateCustomChoice,
  detectProjectLifecycle,
  generateRecommendations
};

/** @param {string} query @returns {Promise<string>} */
function promptUser(query) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(query, ans => { rl.close(); resolve(ans.trim()); }));
}

/** @param {Partial<import('../types/index.d.ts').ProjectProfile>} detectedProfile @param {boolean} isGreenfield @returns {import('../types/index.d.ts').AdvisorQuestion[]} */
function buildCoreContextQuestions(detectedProfile, isGreenfield) {
  /** @type {import('../types/index.d.ts').AdvisorQuestion[]} */
  const list = [
    {
      id: 'project_lifecycle',
      title: '🏗️ ¿En qué etapa del ciclo de vida se encuentra el proyecto?',
      options: [
        isGreenfield ? 'Proyecto Nuevo (Greenfield): Comenzando desde cero sin dependencias previas [Recomendado]' : 'Proyecto Nuevo (Greenfield): Comenzando desde cero sin dependencias previas',
        !isGreenfield ? 'En Construcción (Activo): Desarrollo activo, agregando módulos y stack en evolución [Recomendado]' : 'En Construcción (Activo): Desarrollo activo, agregando módulos y stack en evolución',
        'Mantenimiento (Legacy / Maduro): Base de código establecida, estabilidad crítica y foco en seguridad',
        '[Otra / Personalizada]'
      ]
    },
    { id: 'project_summary', type: 'text', title: '📝 Describe en 1-2 frases el propósito del proyecto y su usuario objetivo:', defaultValue: detectedProfile.summary || 'Aplicación modular enfocada en simplicidad y mantenibilidad' },
    {
      id: 'project_domain',
      title: '🧭 ¿A qué dominio o vertical pertenece el proyecto?',
      options: ['SaaS / Aplicación Web Corporativa', 'Fintech / Pagos / Precisión Financiera (Invariantes estrictos)', 'Salud / Datos Sensibles / Privacidad (PII/Compliance)', 'E-commerce / Catálogo y Pedidos', 'Portal de Contenidos / Blog / Marketing', 'Herramienta CLI / Librería / DevTool', 'Datos / Scraping / IA / Pipeline RAG', '[Otra / Personalizada]']
    },
    {
      id: 'domain_invariants',
      title: '⚖️ ¿Cuál es la regla o invariante crítica que nunca debe romperse?',
      options: ['Simplicidad KISS, cero dependencias innecesarias y fallas explícitas [Recomendado]', 'Precisión numérica/financiera, idempotencia y auditoría inmutable', 'Privacidad de datos (PII), validación estricta y cero secretos en logs', 'Operación Offline-First con cola de sincronización resiliente', 'Alto rendimiento / baja latencia y cobertura de pruebas estricta', '[Otra / Personalizada]']
    },
    { id: 'project_non_goals', type: 'text', title: '🚫 ¿Qué queda explícitamente FUERA de alcance en esta etapa (Non-Goals)?', defaultValue: 'Evitar abstracciones prematuras y features fuera del flujo principal' }
  ];
  if (isGreenfield) {
    list.push({
      id: 'project_purpose',
      title: '🏗️ ¿Qué tipo de proyecto deseas crear desde cero?',
      options: ['SaaS Fullstack (Monorepo con Web + Mobile + API)', 'Portal de Contenidos / Blog / SSG con Atomic Design (Astro)', 'Backend / Microservicio API (Go, FastAPI, NestJS, Rust)', 'Pipeline de Datos / Scraper / RAG (Python, Vector DB, Docker)', 'Aplicación Móvil (React Native / Expo, Flutter)', 'Herramienta CLI / Scripting Autónomo', '[Otra / Personalizada]']
    });
  }
  list.push({
    id: 'architecture_pattern',
    title: '🏛️ ¿Qué patrón de arquitectura deseas que gobierne el proyecto?',
    options: ['Hexagonal Architecture (Ports & Adapters) [Recomendado para APIs y Core]', 'Event-Driven / Reactive (WebSockets, EventBus, Zero Polling)', 'Pipeline ETL / RAG Ingest & Distillation [Recomendado para Datos]', 'Vertical Slice Architecture (Agrupado por features/negocio)', 'Modular Monolith con Monorepo Packages', 'Minimalist Flat Scripting (Scripts modulares sin over-engineering)', '[Otra / Personalizada]']
  });
  return list;
}

/** @param {Partial<import('../types/index.d.ts').ProjectProfile>} detectedProfile @param {Partial<import('../types/index.d.ts').TechStackFlags>} stack @returns {string[]} */
function buildDistributionOptions(detectedProfile, stack) {
  /** @type {string[]} */
  const opts = [];
  if (stack.hasAstro) {
    opts.push('Atomic Design UI (src/components/atoms, molecules, organisms, layouts, pages) [⭐ Recomendado para Astro y Design Systems]', 'Modular Estándar (src/components, src/services, src/utils, src/routes)', 'Vertical Slice / Feature-Driven (features/explore, features/missions, etc.)');
  } else if (stack.hasNext && !stack.hasTurbo) {
    opts.push('Next.js App Router Estándar (app/(routes), components/ui, lib/, hooks/) [⭐ Recomendado para Next.js]', 'Atomic Design UI (components/atoms, molecules, organisms, templates) [⭐ Ideal si usas Design System]', 'Vertical Slice / Feature-Driven (features/auth, features/billing con componentes locales)');
  } else if (stack.hasTurbo || stack.hasPnpmWorkspace) {
    opts.push('Monorepo Packages (apps/web, apps/mobile, apps/api, packages/ui, packages/core) [⭐ Recomendado para Monorepos]', 'Monorepo + Atomic Design (apps/* + packages/ui/src/atoms, molecules, organisms)', 'Vertical Slice Monorepo (apps/* + features/*)');
  } else if (detectedProfile.archetype === 'MOBILE_CROSS_PLATFORM' || stack.hasExpo) {
    opts.push('Mobile Feature-First (src/features/screens, src/components/ui, src/navigation, src/hooks) [⭐ Recomendado para Expo / React Native]', 'Atomic Design UI (src/components/atoms, molecules, organisms, screens)', 'Modular Estándar (src/screens, src/components, src/services)');
  } else if (detectedProfile.archetype === 'CHROME_EXTENSION') {
    opts.push('Web Extension Layout (src/background, src/popup, src/content, src/options, manifest.json) [⭐ Recomendado para Manifest V3]', 'Feature-Driven Extension (features/tab-sync, features/ui, features/storage)');
  } else if (detectedProfile.archetype === 'SYSTEM_CLI_RUST_GO') {
    opts.push('System CLI Layout (src/cli, src/commands, src/core, src/terminal) [⭐ Recomendado para CLIs]', 'Capas Hexagonales (domain/, application/, infrastructure/, adapters/)');
  } else if (detectedProfile.archetype === 'DATA_PIPELINE_RAG') {
    opts.push('Data Vault & Pipelines (ingest/, processing/, storage/, models/, vault/, tests/) [⭐ Recomendado para RAG y Datos]', 'Capas Hexagonales (domain/, application/, infrastructure/, adapters/)', 'Modular Estándar (scripts/, data/, models/, utils/)');
  } else if (detectedProfile.archetype === 'BACKEND_API_ONLY' || stack.hasGo || stack.hasRust) {
    opts.push('Capas Hexagonales (domain/, application/, infrastructure/, adapters/) [⭐ Recomendado para APIs y DDD]', 'Vertical Slice Architecture (features/users, features/billing agrupando handlers y db)', 'Modular Estándar Plano (controllers/, services/, models/, routes/)');
  } else {
    opts.push('Atomic Design UI (src/components/atoms, molecules, organisms, layouts, pages) [⭐ Recomendado para UI y Design Systems]', 'Vertical Slice / Feature-Driven (features/auth, features/dashboard con sus propios componentes)', 'Capas Hexagonales (domain/, application/, infrastructure/, adapters/)', 'Modular Estándar (src/components, src/services, src/utils, src/routes)', 'Monorepo Packages (apps/*, packages/* con Turborepo o pnpm)');
  }
  const pool = ['Atomic Design UI (src/components/atoms, molecules, organisms, layouts, pages)', 'Vertical Slice / Feature-Driven (features/auth, features/billing con componentes locales)', 'Capas Hexagonales (domain/, application/, infrastructure/, adapters/)', 'Next.js App Router Estándar (app/(routes), components/ui, lib/, hooks/)', 'Data Vault & Pipelines (ingest/, processing/, storage/, models/, vault/)', 'Modular Estándar Plano (src/components, src/services, src/utils, src/routes)'];
  for (const std of pool) {
    if (!opts.some(opt => opt.includes(std.split(' ')[0]))) opts.push(std);
  }
  opts.push('[Otra / Personalizada]');
  return opts;
}

/** @param {Partial<import('../types/index.d.ts').ProjectProfile>} detectedProfile @param {Partial<import('../types/index.d.ts').TechStackFlags>} stack @param {boolean} isGreenfield @returns {import('../types/index.d.ts').AdvisorQuestion[]} */
function buildStackPolicyQuestions(detectedProfile, stack, isGreenfield) {
  /** @type {import('../types/index.d.ts').AdvisorQuestion[]} */
  const list = [{ id: 'file_distribution', title: '📂 ¿Cómo prefieres distribuir y estructurar las carpetas del proyecto?', options: buildDistributionOptions(detectedProfile, stack) }];
  if (stack.hasNext || stack.hasAstro || stack.hasExpo || stack.hasVite || isGreenfield) {
    list.push({
      id: 'styling_strategy',
      title: '🎨 ¿Cuál es la estrategia de estilos y UI (CSS / Tailwind / Native)?',
      options: ['Mixto: CSS Puro / Modules + TailwindCSS (Híbrido utilitario y modular)', 'TailwindCSS Puro / Tailwind v4 (Utilitarios y directivas)', 'CSS3 Puro & CSS Modules Estricto (Prohibición estricta de Tailwind / Cero Bloat)', 'Native StyleSheet puro (React Native / Expo sin abstracciones)', 'CSS-in-JS (Styled-Components o Emotion)', 'Sin Estilos / Headless (APIs, Pipelines, CLIs sin frontend)', '[Otra / Personalizada]']
    });
  }
  const linterPool = ['Biome (Linter + Formatter ultra-rápido todo-en-uno)', 'ESLint + Prettier + TypeScript Strict', 'Ruff + Black + MyPy (Python moderno de alto rendimiento)', 'Golangci-lint + Go Fmt (Go)', 'Cargo Clippy + Cargo Fmt (Rust)'];
  let idx = 0;
  if (stack.hasPython || stack.hasFastApi || stack.hasDjango || stack.hasFlask) idx = 2;
  else if (stack.hasGo) idx = 3;
  else if (stack.hasRust) idx = 4;
  else if (!stack.hasBiome && stack.hasPackageJson) idx = 1;
  list.push({ id: 'coding_styles', title: '📏 ¿Qué herramientas de linter, formato y calidad gobernarán el código?', options: [linterPool[idx], ...linterPool.filter((_, i) => i !== idx), '[Otra / Personalizada]'] });
  list.push({ id: 'shield_rigidity', title: '🛡️ ¿Qué nivel de rigidez de seguridad deseas activar?', options: ['Standard (Moderado): Bloquea comandos destructivos y audita tipos/linters [Recomendado]', 'Strict (Paranoico): Intercepta comandos, protege git force-push/reset y bloquea installs sin auditoría', 'Fast-Track (Ágil): Modo advertencia informativo sin bloqueos físicos', '[Otra / Personalizada]'] });
  list.push({ id: 'crew_flavor', title: '🎭 ¿Qué tema de nomenclatura deseas para los roles de gobernanza?', options: ['Estándar (Funcional): Nombres técnicos claros (LeadOrchestrator, SecurityGuardrail) [Recomendado]', 'Naval (Opcional, Dominio Público): Roles marítimos (Bridge, Lower Deck, Sim Deck) — 0 tokens extra', 'Local Privado: Carga alias y zona de simulación desde .agent-theme.local.json (fuera de Git)', '[Otra / Personalizada]'] });
  const unconfirmed = (detectedProfile.techInventory || []).filter(t => t.status === 'detected' || t.status === 'inferred');
  if (unconfirmed.length > 0) {
    list.push({ id: 'stack_confirmation', type: 'text', title: `🔍 Tecnologías detectadas/inferidas (${unconfirmed.map(t => `${t.id} (${t.status})`).join(', ')}). Pulsa Enter para confirmarlas todas, o indica cuáles marcar como obsoletas (ej. "deprecated: react"):`, defaultValue: 'confirm-all' });
  }
  return list;
}

/**
 * Returns interactive questions tailored to the detected archetype and stack.
 * @param {Partial<import('../types/index.d.ts').ProjectProfile>} [detectedProfile]
 * @returns {import('../types/index.d.ts').AdvisorQuestion[]}
 */
export function getTailoredQuestions(detectedProfile = {}) {
  const isGreenfield = detectedProfile.archetype === 'GREENFIELD_EMPTY';
  const stack = detectedProfile.techStack || {};
  return [...buildCoreContextQuestions(detectedProfile, isGreenfield), ...buildStackPolicyQuestions(detectedProfile, stack, isGreenfield)];
}

/**
 * Runs interactive or automatic lifecycle advisor.
 * @param {string} [targetDir]
 * @param {{ yes?: boolean }} [options]
 * @returns {Promise<import('../types/index.d.ts').LifecycleProfile>}
 */
export async function runLifecycleAdvisor(targetDir = process.cwd(), options = {}) {
  const resolved = path.resolve(targetDir);
  console.log(`\n\x1b[38;5;220m==============================================================================\x1b[0m`);
  console.log(`\x1b[1mISS-ENTERPRISE: ASESOR DE CICLO DE VIDA Y DIAGNÓSTICO DE BRECHAS\x1b[0m`);
  console.log(`\x1b[38;5;220m==============================================================================\x1b[0m\n`);
  const detection = detectProjectLifecycle(resolved);
  console.log(`\x1b[1mProyecto inspeccionado:\x1b[0m \x1b[36m${resolved}\x1b[0m\n- Commits detectados: \x1b[1m${detection.commitCount}\x1b[0m | Etapa sugerida: \x1b[32m${detection.inferredStage.toUpperCase()}\x1b[0m\n`);
  let chosenStage = detection.inferredStage;
  if (!options.yes && process.stdin.isTTY) {
    console.log(`\x1b[1m¿En qué etapa del ciclo de vida se encuentra el proyecto?\x1b[0m\n1) Greenfield (Nuevo)\n2) In-Construction (Activo)\n3) Maintenance (Maduro)`);
    const ans = await promptUser(`Selecciona [1-3, defecto=${chosenStage === 'greenfield' ? 1 : chosenStage === 'construction' ? 2 : 3}]: `);
    if (ans === '1') chosenStage = PROJECT_LIFECYCLE.GREENFIELD;
    else if (ans === '2') chosenStage = PROJECT_LIFECYCLE.IN_CONSTRUCTION;
    else if (ans === '3') chosenStage = PROJECT_LIFECYCLE.MAINTENANCE;
  }
  console.log(`\n\x1b[1mDiagnóstico para etapa:\x1b[0m \x1b[38;5;220m${chosenStage.toUpperCase()}\x1b[0m`);
  const recommendations = generateRecommendations(chosenStage, detection.gaps);
  recommendations.forEach((rec, idx) => console.log(`\n\x1b[38;5;220m[${idx + 1}] ${rec.category}: \x1b[1m${rec.title}\x1b[0m\n    ${rec.details}`));
  const profile = { evaluatedAt: new Date().toISOString(), lifecycleStage: chosenStage, targetDir: resolved, metrics: { commitCount: detection.commitCount, gaps: detection.gaps }, recommendations };
  const agentsDir = path.join(resolved, '.agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  const outFile = path.join(agentsDir, 'project-profile.json');
  fs.writeFileSync(outFile, JSON.stringify(profile, null, 2), 'utf-8');
  const manifestPath = path.join(agentsDir, 'governance.manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      if (manifest?.project) { manifest.project.lifecycle = chosenStage; fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8'); }
    } catch { /* fallback: unreadable manifest */ }
  }
  console.log(`\n\x1b[32m✔ Perfil guardado en:\x1b[0m \x1b[36m${outFile}\x1b[0m\n`);
  return profile;
}
