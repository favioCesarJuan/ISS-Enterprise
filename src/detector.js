/**
 * ==============================================================================
 * 🛰️ ISS-ENTERPRISE: TACTICAL PROJECT DETECTOR & SCANNER
 * ==============================================================================
 * Inspects a directory and its workspace units to identify stack signatures,
 * confidence hierarchy (detected, active, inferred, confirmed, deprecated),
 * frameworks, styling strategies, and project archetypes.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import { readGovernanceManifest } from './manifest.js';

export const ARCHETYPES = {
  GREENFIELD_EMPTY: 'GREENFIELD_EMPTY',
  FULLSTACK_MONOREPO: 'FULLSTACK_MONOREPO',
  CONTENT_SSG_PORTAL: 'CONTENT_SSG_PORTAL',
  DATA_PIPELINE_RAG: 'DATA_PIPELINE_RAG',
  STANDALONE_SCRIPT_PROTOTYPE: 'STANDALONE_SCRIPT_PROTOTYPE',
  BACKEND_API_ONLY: 'BACKEND_API_ONLY',
  MOBILE_CROSS_PLATFORM: 'MOBILE_CROSS_PLATFORM',
  CHROME_EXTENSION: 'CHROME_EXTENSION',
  SYSTEM_CLI_RUST_GO: 'SYSTEM_CLI_RUST_GO'
};

const CONFIDENCE_BY_STATUS = {
  confirmed: 1.0,
  active: 0.95,
  detected: 0.7,
  inferred: 0.6,
  deprecated: 0.0
};

/** @param {string} filePath @returns {Record<string, any> | null} */
function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { /* fallback: invalid JSON treated as absent */
    return null;
  }
}

/** @param {string} targetDir */
function inspectMobileSignals(targetDir) {
  const pkg = readJsonSafe(path.join(targetDir, 'package.json'));
  const pkgDeps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const hasExpoJson = Boolean(readJsonSafe(path.join(targetDir, 'app.json'))?.expo);
  const hasExpoCfg = hasExpoJson || ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs', 'eas.json'].some(f => fs.existsSync(path.join(targetDir, f)));
  const pubspec = path.join(targetDir, 'pubspec.yaml');
  const flutter = fs.existsSync(pubspec) && /\bflutter\s*:/m.test(fs.readFileSync(pubspec, 'utf-8'));
  const capacitor = ['capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.json'].some(f => fs.existsSync(path.join(targetDir, f)));
  const native = fs.existsSync(path.join(targetDir, 'ios')) || fs.existsSync(path.join(targetDir, 'android')) || fs.existsSync(path.join(targetDir, 'Info.plist')) || fs.existsSync(path.join(targetDir, 'AndroidManifest.xml'));
  return { expo: hasExpoCfg || 'expo' in pkgDeps, flutter, capacitor, reactNative: 'react-native' in pkgDeps, native };
}

/**
 * @param {Map<string, import('../types/index.d.ts').TechInventoryEntry>} map
 * @param {string} id
 * @param {import('../types/index.d.ts').TechConfidenceStatus} status
 * @param {string} source
 * @param {string} scope
 */
function recordTechSignal(map, id, status, source, scope) {
  const priority = { deprecated: 5, confirmed: 4, active: 3, detected: 2, inferred: 1 };
  const existing = map.get(id);
  if (!existing) {
    map.set(id, { id, status, confidence: CONFIDENCE_BY_STATUS[status], sources: [source], scopes: [scope] });
    return;
  }
  if (!existing.sources.includes(source)) existing.sources.push(source);
  if (!existing.scopes.includes(scope)) existing.scopes.push(scope);
  if (priority[status] > priority[existing.status]) {
    existing.status = status;
    existing.confidence = CONFIDENCE_BY_STATUS[status];
  }
}

/**
 * @param {string} targetDir
 * @param {string[]} entries
 * @param {string} scopeLabel
 * @param {Map<string, import('../types/index.d.ts').TechInventoryEntry>} techMap
 */
function scanPythonSignals(targetDir, entries, scopeLabel, techMap) {
  let pyManifest = '';
  for (const pf of ['requirements.txt', 'pyproject.toml']) {
    if (!fs.existsSync(path.join(targetDir, pf))) continue;
    recordTechSignal(techMap, 'python', 'active', pf, scopeLabel);
    try { pyManifest += '\n' + fs.readFileSync(path.join(targetDir, pf), 'utf-8'); } catch { /* fallback: unreadable python manifest */ }
  }
  if (!pyManifest && entries.some(e => e.endsWith('.py'))) recordTechSignal(techMap, 'python', 'inferred', '*.py', scopeLabel);
  if (/fastapi/i.test(pyManifest)) recordTechSignal(techMap, 'fastapi', 'detected', 'python-manifest', scopeLabel);
  if (/django/i.test(pyManifest)) recordTechSignal(techMap, 'django', 'detected', 'python-manifest', scopeLabel);
  if (/flask/i.test(pyManifest)) recordTechSignal(techMap, 'flask', 'detected', 'python-manifest', scopeLabel);
  if (entries.some(e => /rag|scraper|ingest|pipeline/i.test(e)) || /chromadb|langchain|llama-index|qdrant/i.test(pyManifest)) {
    recordTechSignal(techMap, 'rag', 'inferred', 'pipeline-heuristics', scopeLabel);
  }
}

/**
 * @param {string} targetDir
 * @param {string} scopeLabel
 * @param {Map<string, import('../types/index.d.ts').TechInventoryEntry>} techMap
 */
function scanLanguageAndMobileSignals(targetDir, scopeLabel, techMap) {
  if (fs.existsSync(path.join(targetDir, 'go.mod'))) recordTechSignal(techMap, 'go', 'active', 'go.mod', scopeLabel);
  if (fs.existsSync(path.join(targetDir, 'Cargo.toml'))) recordTechSignal(techMap, 'rust', 'active', 'Cargo.toml', scopeLabel);
  const hasTauri = fs.existsSync(path.join(targetDir, 'src-tauri', 'tauri.conf.json'));
  if (hasTauri) recordTechSignal(techMap, 'tauri', 'active', 'tauri.conf.json', scopeLabel);

  const mobSig = inspectMobileSignals(targetDir);
  if (mobSig.expo) recordTechSignal(techMap, 'expo', 'active', 'expo-signals', scopeLabel);
  if (mobSig.flutter) recordTechSignal(techMap, 'flutter', 'active', 'pubspec.yaml', scopeLabel);
  if (mobSig.capacitor) recordTechSignal(techMap, 'capacitor', 'active', 'capacitor.config', scopeLabel);
  if (mobSig.reactNative) recordTechSignal(techMap, 'react-native', 'detected', 'package.json', scopeLabel);

  const mf = readJsonSafe(path.join(targetDir, 'manifest.json'));
  const isChromeExtension = Boolean(mf && (mf.manifest_version === 2 || mf.manifest_version === 3));
  if (isChromeExtension) recordTechSignal(techMap, 'chrome-extension', 'active', 'manifest.json', scopeLabel);

  return { mobSig, hasTauri, isChromeExtension };
}

/**
 * Scans a single directory (root or workspace unit) and records tech signals.
 * @param {string} targetDir
 * @param {string} scopeLabel
 * @param {Map<string, import('../types/index.d.ts').TechInventoryEntry>} techMap
 */
function scanDirectorySignals(targetDir, scopeLabel, techMap) {
  /** @type {string[]} */
  let entries = [];
  try { entries = fs.readdirSync(targetDir); } catch { /* fallback: unreadable dir */ }
  const hasFile = (/** @type {string} */ f) => fs.existsSync(path.join(targetDir, f));
  const hasPattern = (/** @type {RegExp} */ re) => entries.some(e => re.test(e));

  const pkg = readJsonSafe(path.join(targetDir, 'package.json'));
  const allDeps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const scriptsStr = JSON.stringify(pkg?.scripts || {});

  if (pkg) recordTechSignal(techMap, 'nodejs', 'active', 'package.json', scopeLabel);
  if (hasFile('turbo.json')) recordTechSignal(techMap, 'turbo', 'active', 'turbo.json', scopeLabel);
  if (hasFile('pnpm-workspace.yaml')) recordTechSignal(techMap, 'pnpm-workspace', 'active', 'pnpm-workspace.yaml', scopeLabel);
  if ('next' in allDeps) recordTechSignal(techMap, 'next', hasPattern(/^next\.config\./) || /\bnext\b/.test(scriptsStr) ? 'active' : 'detected', 'package.json', scopeLabel);
  if ('@nestjs/core' in allDeps) recordTechSignal(techMap, 'nestjs', hasFile('nest-cli.json') || /\bnest\b/.test(scriptsStr) ? 'active' : 'detected', 'package.json', scopeLabel);
  if ('astro' in allDeps || hasPattern(/^astro\.config\./)) recordTechSignal(techMap, 'astro', hasPattern(/^astro\.config\./) || /\bastro\b/.test(scriptsStr) ? 'active' : 'detected', 'astro', scopeLabel);
  if ('vite' in allDeps || hasPattern(/^vite\.config\./)) recordTechSignal(techMap, 'vite', hasPattern(/^vite\.config\./) || /\bvite\b/.test(scriptsStr) ? 'active' : 'detected', 'vite', scopeLabel);
  if ('tailwindcss' in allDeps || '@tailwindcss/vite' in allDeps || hasPattern(/^tailwind\.config\./)) recordTechSignal(techMap, 'tailwind', hasPattern(/^tailwind\.config\./) || '@tailwindcss/vite' in allDeps ? 'active' : 'detected', 'tailwind', scopeLabel);
  if ('@biomejs/biome' in allDeps || hasFile('biome.json')) recordTechSignal(techMap, 'biome', hasFile('biome.json') ? 'active' : 'detected', 'biome', scopeLabel);
  if ('drizzle-orm' in allDeps) recordTechSignal(techMap, 'drizzle', hasPattern(/^drizzle\.config\./) ? 'active' : 'detected', 'package.json', scopeLabel);
  if ('playwright' in allDeps || '@playwright/test' in allDeps || hasPattern(/^playwright\.config\./)) recordTechSignal(techMap, 'playwright', hasPattern(/^playwright\.config\./) ? 'active' : 'detected', 'playwright', scopeLabel);
  if (hasFile('.maestro')) recordTechSignal(techMap, 'maestro', 'active', '.maestro', scopeLabel);
  if (hasFile('Dockerfile') || hasFile('docker-compose.yml')) recordTechSignal(techMap, 'docker', 'active', 'Dockerfile', scopeLabel);

  scanPythonSignals(targetDir, entries, scopeLabel, techMap);
  const { mobSig, hasTauri, isChromeExtension } = scanLanguageAndMobileSignals(targetDir, scopeLabel, techMap);

  const rulesContent = hasFile('rules.md') ? fs.readFileSync(path.join(targetDir, 'rules.md'), 'utf-8') : '';
  const forbidsTailwind = /(?:no\s+tailwind|prohibit.*tailwind|forbid.*tailwind|STRICT_NO_TAILWIND|pure CSS3)/i.test(rulesContent);
  const hasTw = 'tailwindcss' in allDeps || '@tailwindcss/vite' in allDeps || hasPattern(/^tailwind\.config\./);
  const hasCssMod = hasFile('style.css') || hasPattern(/\.module\.css$/) || 'astro' in allDeps || hasPattern(/^astro\.config\./);

  let stylingStrategy = 'UNKNOWN';
  if (hasTw && hasCssMod) stylingStrategy = 'MIXED_CSS_TAILWIND';
  else if (hasTw) stylingStrategy = 'TAILWIND_PURE';
  else if (forbidsTailwind) stylingStrategy = 'STRICT_NO_TAILWIND';
  else if ((mobSig.expo || mobSig.flutter) && !hasTw) stylingStrategy = 'NATIVE_STYLESHEET';
  else if (!('next' in allDeps) && !('astro' in allDeps) && !mobSig.expo && !('vite' in allDeps)) stylingStrategy = 'HEADLESS_NO_UI';

  return { pkg, entries, mobSig, hasTauri, isChromeExtension, stylingStrategy };
}

/** @param {string} rootDir */
function discoverWorkspaceDirs(rootDir) {
  /** @type {Array<{ relPath: string, fullPath: string }>} */
  const dirs = [];
  for (const parent of ['apps', 'packages', 'services', 'libs']) {
    const pDir = path.join(rootDir, parent);
    if (!fs.existsSync(pDir) || !fs.statSync(pDir).isDirectory()) continue;
    for (const ent of fs.readdirSync(pDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
      dirs.push({ relPath: `${parent}/${ent.name}`, fullPath: path.join(pDir, ent.name) });
    }
  }
  return dirs;
}

/**
 * @param {string} dir
 * @param {string[]} entries
 * @param {{ isChromeExtension: boolean }} rootScan
 * @param {import('../types/index.d.ts').TechStackFlags} techStack
 * @param {(id: string) => boolean} has
 * @returns {{ archetype: string, summary: string }}
 */
function resolveArchetypeFromStack(dir, entries, rootScan, techStack, has) {
  if ((techStack.hasTurbo || techStack.hasPnpmWorkspace) && (fs.existsSync(path.join(dir, 'apps')) || fs.existsSync(path.join(dir, 'packages')))) {
    return { archetype: ARCHETYPES.FULLSTACK_MONOREPO, summary: 'Complex Monorepo with workspaces and distributed packages.' };
  }
  if (techStack.hasExpo || techStack.hasFlutter || techStack.hasCapacitor || (has('react-native') && !techStack.hasNext)) {
    const summary = techStack.hasFlutter ? 'Mobile Cross-Platform Application (Flutter / Dart).' : techStack.hasCapacitor ? 'Mobile Cross-Platform Application (Capacitor).' : 'Mobile Cross-Platform Application (Expo / React Native).';
    return { archetype: ARCHETYPES.MOBILE_CROSS_PLATFORM, summary };
  }
  if (rootScan.isChromeExtension) return { archetype: ARCHETYPES.CHROME_EXTENSION, summary: 'Browser Web Extension (Manifest V3 / WebExtensions).' };
  if (techStack.hasAstro) return { archetype: ARCHETYPES.CONTENT_SSG_PORTAL, summary: 'Content & SSG Portal powered by Astro.' };
  if (techStack.hasPython && (has('rag') || techStack.hasDocker)) return { archetype: ARCHETYPES.DATA_PIPELINE_RAG, summary: 'Data Engineering, Web Scraper, or RAG Pipeline.' };
  if ((techStack.hasGo || techStack.hasRust) && !techStack.hasNest && !techStack.hasNext && !techStack.hasExpo && !entries.some(e => /api|server|routes/i.test(e))) {
    return { archetype: ARCHETYPES.SYSTEM_CLI_RUST_GO, summary: 'High-Performance System CLI or Native Tool (Rust / Go).' };
  }
  if (techStack.hasGo || techStack.hasRust || techStack.hasFastApi || techStack.hasDjango || techStack.hasFlask || (techStack.hasNest && !techStack.hasNext && !techStack.hasExpo)) {
    return { archetype: ARCHETYPES.BACKEND_API_ONLY, summary: 'Backend Service or API without dedicated frontend.' };
  }
  if (techStack.hasPython && !techStack.hasPackageJson) return { archetype: ARCHETYPES.DATA_PIPELINE_RAG, summary: 'Python-centric Data or Scripting project.' };
  return { archetype: ARCHETYPES.STANDALONE_SCRIPT_PROTOTYPE, summary: 'Modular application or prototype scripts.' };
}

/**
 * Scans a target directory and returns an exhaustive archetype profile with confidence inventory.
 * @param {string} [targetDir]
 * @returns {import('../types/index.d.ts').ProjectProfile} Archetype profile
 */
export function detectProject(targetDir = process.cwd()) {
  const dir = path.resolve(targetDir);
  if (!fs.existsSync(dir)) return { archetype: ARCHETYPES.GREENFIELD_EMPTY, exists: false, path: dir, summary: 'Directory does not exist yet (Greenfield).' };

  const entries = fs.readdirSync(dir);
  if (entries.filter(e => !e.startsWith('.')).length === 0) return { archetype: ARCHETYPES.GREENFIELD_EMPTY, exists: true, path: dir, files: [], summary: 'Empty directory ready for Greenfield creation.' };

  /** @type {Map<string, import('../types/index.d.ts').TechInventoryEntry>} */
  const techMap = new Map();
  const rootScan = scanDirectorySignals(dir, '.', techMap);
  /** @type {string[]} */
  const mobileTargets = [];
  /** @type {import('../types/index.d.ts').WorkspaceUnit[]} */
  const workspaces = [];

  for (const ws of discoverWorkspaceDirs(dir)) {
    /** @type {Map<string, import('../types/index.d.ts').TechInventoryEntry>} */
    const wsTech = new Map();
    const wsScan = scanDirectorySignals(ws.fullPath, ws.relPath, wsTech);
    for (const entry of wsTech.values()) recordTechSignal(techMap, entry.id, entry.status, entry.sources[0], ws.relPath);
    const isMobile = wsScan.mobSig.expo || wsScan.mobSig.flutter || wsScan.mobSig.capacitor || wsScan.mobSig.reactNative || wsScan.mobSig.native;
    if (isMobile) mobileTargets.push(ws.relPath);
    const techIds = Array.from(wsTech.keys());
    workspaces.push({ relPath: ws.relPath, name: wsScan.pkg?.name || path.basename(ws.relPath), techIds, stylingStrategy: wsScan.stylingStrategy, isMobile, isUi: isMobile || techIds.some(t => ['next', 'astro', 'vite', 'tailwind'].includes(t)) });
  }

  const rootPkgDeps = { ...(rootScan.pkg?.dependencies || {}), ...(rootScan.pkg?.devDependencies || {}) };
  const isRealRootMob = 'expo' in rootPkgDeps || 'react-native' in rootPkgDeps || rootScan.mobSig.flutter || rootScan.mobSig.capacitor || rootScan.mobSig.native;
  if ((rootScan.mobSig.expo || rootScan.mobSig.flutter || rootScan.mobSig.capacitor || rootScan.mobSig.reactNative || rootScan.mobSig.native) && (mobileTargets.length === 0 || isRealRootMob)) mobileTargets.push('.');

  for (const prev of readGovernanceManifest(dir)?.stack?.inventory || []) {
    if (prev && (prev.status === 'confirmed' || prev.status === 'deprecated')) recordTechSignal(techMap, prev.id, prev.status, 'governance.manifest.json', prev.scopes?.[0] || '.');
  }

  const techInventory = Array.from(techMap.values());
  const activeSet = new Set(techInventory.filter(t => t.status !== 'deprecated').map(t => t.id));
  const has = (/** @type {string} */ id) => activeSet.has(id);
  const techStack = {
    hasPackageJson: Boolean(rootScan.pkg), hasTurbo: has('turbo'), hasPnpmWorkspace: has('pnpm-workspace'),
    hasNext: has('next'), hasNest: has('nestjs'), hasExpo: has('expo'), hasAstro: has('astro'), hasVite: has('vite'),
    hasFlutter: has('flutter'), hasCapacitor: has('capacitor'), hasMobileApp: mobileTargets.length > 0, hasTauri: has('tauri'),
    hasPython: has('python'), hasFastApi: has('fastapi'), hasDjango: has('django'), hasFlask: has('flask'),
    hasGo: has('go'), hasRust: has('rust'), hasDocker: has('docker'), hasPlaywright: has('playwright'),
    hasMaestro: has('maestro'), hasDrizzle: has('drizzle'), hasBiome: has('biome')
  };
  const { archetype, summary } = resolveArchetypeFromStack(dir, entries, rootScan, techStack, has);
  let stylingStrategy = rootScan.stylingStrategy;
  if (stylingStrategy === 'HEADLESS_NO_UI' && workspaces.some(w => w.isUi)) stylingStrategy = workspaces.find(w => w.isUi && w.stylingStrategy !== 'HEADLESS_NO_UI')?.stylingStrategy || stylingStrategy;
  const confidenceSummary = { active: 0, confirmed: 0, detected: 0, inferred: 0, deprecated: 0 };
  for (const item of techInventory) confidenceSummary[item.status]++;

  return { archetype, path: dir, summary, techStack, stylingStrategy, detectedFrameworks: Object.keys(rootPkgDeps).slice(0, 15), mobileTargets, techInventory, workspaces, confidenceSummary };
}
