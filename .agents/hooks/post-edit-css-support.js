#!/usr/bin/env node
/**
 * ==============================================================================
 * POST-EDIT CSS CROSS-BROWSER SUPPORT GUARD (postInvocation Hook)
 * ==============================================================================
 * Incremental, cache-backed CSS compatibility auditor using Can I Use + Baseline.
 * - First run: automatically performs a one-time baseline scan of all web CSS
 *   files, persists state in `.agents/.cache/css-support-state.json`, and prints
 *   the initial report.
 * - Subsequent runs: uses O(1) stat (mtimeMs + size) + SHA-256 content hash
 *   memory so unchanged files are never re-read or re-parsed, and computes diffs
 *   (resolved vs added findings) so the agent reports exact changes & reasons.
 * ==============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { getHookLabel } from './theme-loader.js';

const STATE_REL_PATH = path.join('.agents', '.cache', 'css-support-state.json');
const DEFAULT_THRESHOLD = 95;
const CACHE_SCHEMA_VERSION = 1;
const WEB_CSS_EXT_RE = /\.(?:css|scss|sass|less|astro|vue|svelte)$/i;
const STYLE_BLOCK_EXT_RE = /\.(?:astro|vue|svelte)$/i;
const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.astro', '.expo',
  'coverage', '.agents', '.audit-runs', '.studio-runs', 'audits',
  '.turbo', '.vercel', 'android', 'ios'
]);

const FAST_PREFILTER_RE = /@supports|@container|@layer|@scope|@starting-style|@property|@view-transition|subgrid|:has\s*\(|oklch|oklab|color-mix|light-dark|backdrop-filter|text-wrap|anchor-name|position-anchor|animation-timeline|scroll-timeline|field-sizing|interpolate-size|calc-size|\d(?:dvh|svh|lvh|dvw|svw)\b|aspect-ratio|:focus-visible|overscroll-behavior/i;

export const CSS_FEATURES = [
  { key: 'subgrid', title: 'CSS Subgrid', pattern: /\bgrid-template-(?:columns|rows)\s*:\s*[^;]*\bsubgrid\b/i, strategy: 'at-supports', probe: '@supports (grid-template-rows: subgrid)', fallbackGlobal: 94.7, fallbackCoreOk: true },
  { key: 'has', title: ':has() relational pseudo-class', pattern: /:has\s*\(/i, strategy: 'at-supports-selector', probe: '@supports selector(:has(*))', fallbackGlobal: 96.0, fallbackCoreOk: true },
  { key: 'container-queries', title: 'CSS Container Queries', pattern: /(?:@container\b|\bcontainer-type\s*:)/i, strategy: 'at-supports', probe: '@supports (container-type: inline-size)', fallbackGlobal: 93.5, fallbackCoreOk: true },
  { key: 'cascade-layers', title: 'CSS Cascade Layers (@layer)', pattern: /@layer\b/i, strategy: 'at-rule-safe', probe: null, fallbackGlobal: 95.0, fallbackCoreOk: true },
  { key: 'oklch', title: 'oklch()/oklab() colors', pattern: /\b(?:oklch|oklab)\s*\(/i, strategy: 'cascade', probe: null, fallbackGlobal: 95.3, fallbackCoreOk: true },
  { key: 'color-mix', title: 'color-mix()', pattern: /\bcolor-mix\s*\(/i, strategy: 'cascade', probe: null, fallbackGlobal: 93.0, fallbackCoreOk: true },
  { key: 'light-dark', title: 'light-dark()', pattern: /\blight-dark\s*\(/i, strategy: 'cascade', probe: null, fallbackGlobal: 86.0, fallbackCoreOk: true },
  { key: 'backdrop-filter', title: 'backdrop-filter', pattern: /\bbackdrop-filter\s*:/i, strategy: 'at-supports', probe: '@supports ((-webkit-backdrop-filter: blur(8px)) or (backdrop-filter: blur(8px)))', fallbackGlobal: 96.0, fallbackCoreOk: true },
  { key: 'text-wrap-balance', title: 'text-wrap: balance/pretty', pattern: /\btext-wrap\s*:\s*(?:balance|pretty)\b/i, strategy: 'cascade', probe: null, fallbackGlobal: 89.0, fallbackCoreOk: true },
  { key: 'anchor-positioning', title: 'CSS Anchor Positioning', pattern: /\b(?:anchor-name|position-anchor|position-area)\s*:/i, strategy: 'at-supports', probe: '@supports (anchor-name: --a)', fallbackGlobal: 64.3, fallbackCoreOk: false },
  { key: 'scroll-driven-animations', title: 'Scroll-Driven Animations', pattern: /\b(?:animation-timeline|scroll-timeline|view-timeline)\s*:/i, strategy: 'at-supports', probe: '@supports (animation-timeline: scroll())', fallbackGlobal: 72.0, fallbackCoreOk: false },
  { key: 'starting-style', title: '@starting-style', pattern: /@starting-style\b/i, strategy: 'at-rule-safe', probe: null, fallbackGlobal: 84.0, fallbackCoreOk: true },
  { key: 'field-sizing', title: 'field-sizing', pattern: /\bfield-sizing\s*:/i, strategy: 'cascade', probe: null, fallbackGlobal: 70.0, fallbackCoreOk: false },
  { key: 'interpolate-size', title: 'interpolate-size / calc-size()', pattern: /\b(?:interpolate-size\s*:|calc-size\s*\()/i, strategy: 'cascade', probe: null, fallbackGlobal: 68.0, fallbackCoreOk: false },
  { key: 'scope', title: '@scope', pattern: /@scope\b/i, strategy: 'at-rule-safe', probe: null, fallbackGlobal: 80.0, fallbackCoreOk: false },
  { key: 'property', title: '@property', pattern: /@property\s+--/i, strategy: 'at-rule-safe', probe: null, fallbackGlobal: 93.0, fallbackCoreOk: true },
  { key: 'view-transitions', title: '@view-transition / view-transition-name', pattern: /(?:@view-transition\b|\bview-transition-name\s*:)/i, strategy: 'at-rule-safe', probe: null, fallbackGlobal: 82.0, fallbackCoreOk: false },
  { key: 'viewport-units', title: 'Dynamic viewport units (dvh/svh/lvh)', pattern: /\b\d+(?:\.\d+)?(?:dvh|svh|lvh|dvw|svw)\b/i, strategy: 'cascade', probe: null, fallbackGlobal: 94.5, fallbackCoreOk: true }
];

const cssLabel = () => getHookLabel('policy');

/** @param {string} filePath @returns {boolean} */
export function isWebCssFile(filePath) {
  const norm = String(filePath || '').replace(/\\/g, '/');
  if (!WEB_CSS_EXT_RE.test(norm)) return false;
  if (/(?:^|\/)(?:apps\/mobile|node_modules|\.git|dist|build|\.next|\.astro|\.audit-runs|\.studio-runs|audits|\.agents)\//.test(norm)) return false;
  return true;
}

/** @param {string} rootDir @param {number} [maxFiles] @returns {string[]} */
export function listWebCssFiles(rootDir, maxFiles = 500) {
  const root = path.resolve(rootDir);
  /** @type {string[]} */
  const results = [];
  /** @param {string} dir @param {number} depth */
  const walk = (dir, depth) => {
    if (depth > 7 || results.length >= maxFiles) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { /* fallback: unreadable dir */ return; }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.agents.backup')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'mobile' && path.basename(dir) === 'apps') continue;
        walk(full, depth + 1);
      } else if (WEB_CSS_EXT_RE.test(entry.name)) {
        results.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(root, 0);
  return results.sort();
}

/** @param {string} [rootDir] @returns {boolean} */
export function hasWebCssSurface(rootDir = process.cwd()) {
  return listWebCssFiles(rootDir, 1).length > 0;
}

/** @returns {{ source: string, generatedAt: string | null, features: Record<string, any> }} */
export function loadCompactSupportIndex() {
  const cacheDir = process.env.CSS_SUPPORT_CACHE_DIR || path.join(os.homedir(), '.cache', 'css-crossbrowser-caniuse');
  const indexPath = path.join(cacheDir, 'css-index.json');
  try {
    if (fs.existsSync(indexPath)) {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
      if (parsed?.features) return { source: 'caniuse-index', generatedAt: parsed.generatedAt || null, features: parsed.features };
    }
  } catch { /* fallback: compact index unavailable */ }
  return { source: 'builtin-estimate', generatedAt: null, features: {} };
}

/** @param {string} raw @param {string} relPath @returns {string} */
function extractStyleText(raw, relPath) {
  if (!STYLE_BLOCK_EXT_RE.test(relPath)) return raw.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [];
  for (const m of raw.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) blocks.push(m[1] || '');
  return blocks.join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** @param {string} css @param {string} strategy @param {string | null} probe @returns {boolean} */
function hasGuardInCss(css, strategy, probe) {
  if (strategy === 'at-supports' || strategy === 'at-supports-selector') {
    if (!/@supports\s+(?!not\b)/i.test(css)) return false;
    if (!probe) return true;
    const token = probe.replace(/^@supports\s+/i, '').slice(0, 18).toLowerCase();
    return css.toLowerCase().includes(token.split(':')[0]);
  }
  if (strategy === 'cascade') {
    return /(?:min-height|height)\s*:\s*\d+(?:\.\d+)?vh\b/i.test(css) || /#[0-9a-f]{3,8}\b|rgb\(/i.test(css);
  }
  return false;
}

/** @param {string} strategy @returns {string} */
function strategyToVerdict(strategy) {
  if (strategy === 'cascade') return 'FALLBACK_CASCADE';
  if (strategy === 'at-supports-selector') return 'FALLBACK_AT_SUPPORTS_SELECTOR';
  if (strategy === 'at-rule-safe') return 'FALLBACK_AT_RULE_SAFE';
  return 'FALLBACK_AT_SUPPORTS';
}

/**
 * Analyzes a single web CSS file content against the compact Can I Use index.
 * @param {string} rawContent
 * @param {string} relPath
 * @param {Record<string, any>} indexFeatures
 * @param {number} [threshold]
 */
export function analyzeCssContent(rawContent, relPath, indexFeatures = {}, threshold = DEFAULT_THRESHOLD) {
  const css = extractStyleText(rawContent, relPath);
  if (!css.trim() || !FAST_PREFILTER_RE.test(css)) return { findings: [], antipatterns: [] };

  const antipatterns = [];
  const supportsNot = css.match(/@supports\s+not\b/gi);
  if (supportsNot?.length) {
    antipatterns.push({
      code: 'SUPPORTS_NOT_ANTIPATTERN',
      count: supportsNot.length,
      message: 'Avoid `@supports not (...)` for fallbacks; write base fallback first and enhance inside `@supports (...)`.'
    });
  }

  const findings = [];
  for (const feat of CSS_FEATURES) {
    if (!feat.pattern.test(css)) continue;
    const live = indexFeatures[feat.key];
    const globalSupport = live ? live.globalSupport : feat.fallbackGlobal;
    const missingCore = live ? (live.missingOrPartialCoreBrowsers || []) : (feat.fallbackCoreOk ? [] : [{ browser: 'Core browser gap', status: 'n' }]);
    const meetsPolicy = globalSupport >= threshold && missingCore.length === 0;
    if (meetsPolicy) continue;

    const guarded = hasGuardInCss(css, feat.strategy, feat.probe);
    if (guarded && feat.strategy !== 'at-rule-safe') continue;
    findings.push({
      feature: feat.key,
      title: live?.title || feat.title,
      verdict: strategyToVerdict(feat.strategy),
      globalSupport,
      missingCore: missingCore.map((/** @type {{ browser: string, status: string }} */ m) => `${m.browser} (${m.status})`),
      probe: feat.probe,
      reason: `${globalSupport}% global (< ${threshold}%)${missingCore.length ? ` and core gaps: ${missingCore.map((/** @type {{ browser: string }} */ m) => m.browser).join(', ')}` : ''}`
    });
  }
  return { findings, antipatterns };
}

/** @param {string} statePath @returns {Record<string, any>} */
function readStateCache(statePath) {
  try {
    if (!fs.existsSync(statePath)) return { version: CACHE_SCHEMA_VERSION, files: {} };
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    if (parsed?.version === CACHE_SCHEMA_VERSION && parsed.files) return parsed;
  } catch { /* fallback: reset corrupted cache */ }
  return { version: CACHE_SCHEMA_VERSION, files: {} };
}

/** @param {string} statePath @param {Record<string, any>} state */
function writeStateCache(statePath, state) {
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf-8');
  } catch { /* fallback: read-only workspace */ }
}

/** @param {any[]} prev @param {any[]} curr */
function diffFindings(prev = [], curr = []) {
  const prevKeys = new Set(prev.map(f => f.feature));
  const currKeys = new Set(curr.map(f => f.feature));
  return {
    resolved: prev.filter(f => !currKeys.has(f.feature)),
    added: curr.filter(f => !prevKeys.has(f.feature))
  };
}

/**
 * Runs incremental or automatic initial-baseline CSS cross-browser audit.
 * @param {string} [rootDir]
 * @param {{ files?: string[], full?: boolean, clearCache?: boolean, threshold?: number }} [options]
 */
export function auditWorkspaceCssIncremental(rootDir = process.cwd(), options = {}) {
  const t0 = Date.now();
  const root = path.resolve(rootDir);
  const threshold = Number(options.threshold ?? DEFAULT_THRESHOLD);
  const statePath = path.join(root, STATE_REL_PATH);
  const index = loadCompactSupportIndex();
  const state = options.clearCache ? { version: CACHE_SCHEMA_VERSION, files: {} } : readStateCache(statePath);

  const indexChanged = Boolean(index.generatedAt && state.indexGeneratedAt && state.indexGeneratedAt !== index.generatedAt);
  const thresholdChanged = Boolean(state.threshold && state.threshold !== threshold);
  const isInitialBaseline = !state.initialBaselineCompletedAt || Boolean(options.clearCache);
  const forceReanalyze = indexChanged || thresholdChanged || Boolean(options.full);

  const targetFiles = (isInitialBaseline || options.full || !options.files?.length)
    ? listWebCssFiles(root)
    : options.files.map(f => path.relative(root, path.resolve(root, f)).replace(/\\/g, '/')).filter(isWebCssFile);

  let scanned = 0;
  let skippedStat = 0;
  let skippedHash = 0;
  let cacheDirty = isInitialBaseline || indexChanged || thresholdChanged;
  const resolvedSinceLastRun = [];
  const addedSinceLastRun = [];

  if (isInitialBaseline || options.full || !options.files?.length) {
    const present = new Set(targetFiles);
    for (const cachedRel of Object.keys(state.files)) {
      if (!present.has(cachedRel)) { delete state.files[cachedRel]; cacheDirty = true; }
    }
  }

  for (const rel of targetFiles) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      if (state.files[rel]) { delete state.files[rel]; cacheDirty = true; }
      continue;
    }
    const stat = fs.statSync(abs);
    const prev = state.files[rel];
    if (!forceReanalyze && prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
      skippedStat++;
      continue;
    }
    const raw = fs.readFileSync(abs, 'utf-8');
    const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
    if (!forceReanalyze && prev && prev.sha256 === sha256) {
      prev.mtimeMs = stat.mtimeMs;
      skippedHash++;
      cacheDirty = true;
      continue;
    }
    const { findings, antipatterns } = analyzeCssContent(raw, rel, index.features, threshold);
    const { resolved, added } = diffFindings(prev?.findings || [], findings);
    for (const r of resolved) resolvedSinceLastRun.push({ file: rel, ...r });
    for (const a of added) addedSinceLastRun.push({ file: rel, ...a });
    state.files[rel] = { mtimeMs: stat.mtimeMs, size: stat.size, sha256, checkedAt: new Date().toISOString(), findings, antipatterns };
    scanned++;
    cacheDirty = true;
  }

  state.threshold = threshold;
  state.indexGeneratedAt = index.generatedAt;
  if (isInitialBaseline) state.initialBaselineCompletedAt = new Date().toISOString();
  if (cacheDirty) writeStateCache(statePath, state);

  const filesWithIssues = Object.entries(state.files)
    .filter(([, v]) => (v.findings?.length || 0) > 0 || (v.antipatterns?.length || 0) > 0)
    .map(([file, v]) => ({ file, findings: v.findings || [], antipatterns: v.antipatterns || [] }));

  const unresolvedCount = filesWithIssues.reduce((acc, f) => acc + f.findings.length, 0);
  const antipatternCount = filesWithIssues.reduce((acc, f) => acc + f.antipatterns.length, 0);

  return {
    rootDir: root,
    mode: isInitialBaseline ? 'initial-baseline' : (options.files?.length ? 'incremental-edit' : 'incremental-scan'),
    isInitialBaseline,
    threshold,
    indexSource: index.source,
    elapsedMs: Date.now() - t0,
    stats: { totalTracked: Object.keys(state.files).length, scanned, skippedStat, skippedHash },
    unresolvedCount,
    antipatternCount,
    resolvedSinceLastRun,
    addedSinceLastRun,
    filesWithIssues,
    userReportRequired: isInitialBaseline || unresolvedCount > 0 || antipatternCount > 0 || resolvedSinceLastRun.length > 0
  };
}

/** @param {ReturnType<typeof auditWorkspaceCssIncremental>} report */
export function formatReportText(report) {
  const lines = [
    `${cssLabel()} [CSS-SUPPORT] Mode: ${report.mode} | Source: ${report.indexSource} | Threshold: >= ${report.threshold}% | ${report.elapsedMs}ms`,
    `Cache stats: tracked=${report.stats.totalTracked}, scanned=${report.stats.scanned}, stat-hits=${report.stats.skippedStat}, hash-hits=${report.stats.skippedHash}`
  ];
  if (report.resolvedSinceLastRun.length > 0) {
    lines.push(`Resolved since last check (${report.resolvedSinceLastRun.length}):`);
    for (const r of report.resolvedSinceLastRun) lines.push(`  ✔ ${r.file}: ${r.title} (${r.verdict} resolved)`);
  }
  if (report.filesWithIssues.length === 0) {
    lines.push('✔ No unguarded modern CSS compatibility risks or @supports not antipatterns detected.');
  } else {
    lines.push(`Findings (${report.unresolvedCount} compatibility risk(s), ${report.antipatternCount} antipattern(s) across ${report.filesWithIssues.length} file(s)):`);
    for (const entry of report.filesWithIssues.slice(0, 15)) {
      for (const ap of entry.antipatterns) lines.push(`  ✖ [ANTIPATTERN] ${entry.file}: ${ap.message}`);
      for (const f of entry.findings) {
        lines.push(`  ▲ [${f.verdict}] ${entry.file}: ${f.title} (${f.reason})${f.probe ? ` -> use ${f.probe}` : ''}`);
      }
    }
    if (report.filesWithIssues.length > 15) lines.push(`  ... and ${report.filesWithIssues.length - 15} more file(s). Run with --json for full list.`);
    lines.push('Action: Apply progressive enhancement fallbacks (cascade or @supports) and report to the user which files/properties changed and why.');
  }
  return lines.join('\n');
}

function runSelfTest() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'css-hook-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/styles'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'apps/mobile/src'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'apps/mobile/src/ignored.css'), '.x { anchor-name: --m; }\n');
    const cssFile = path.join(tmpDir, 'src/styles/layout.module.css');
    fs.writeFileSync(cssFile, '.grid { grid-template-rows: subgrid; }\n@supports not (display: grid) { .grid { display: block; } }\n');

    // 1. Cold run triggers automatic initial baseline
    const r1 = auditWorkspaceCssIncremental(tmpDir, { threshold: 95 });
    if (!r1.isInitialBaseline || r1.stats.totalTracked !== 1 || r1.stats.scanned !== 1) throw new Error('Expected initial baseline scan of 1 web CSS file');
    if (r1.antipatternCount !== 1 || r1.unresolvedCount !== 1) throw new Error('Expected 1 antipattern and 1 subgrid finding');

    // 2. Warm run skips file via O(1) stat cache (0 reads)
    const r2 = auditWorkspaceCssIncremental(tmpDir, { threshold: 95 });
    if (r2.isInitialBaseline || r2.stats.scanned !== 0 || r2.stats.skippedStat !== 1) throw new Error('Expected O(1) stat-cache hit on warm run');

    // 3. Editing file to apply progressive enhancement resolves finding & reports diff
    fs.writeFileSync(cssFile, '.grid { display: flex; }\n@supports (grid-template-rows: subgrid) { .grid { display: grid; grid-template-rows: subgrid; } }\n');
    const r3 = auditWorkspaceCssIncremental(tmpDir, { files: ['src/styles/layout.module.css'], threshold: 95 });
    if (r3.unresolvedCount !== 0 || r3.antipatternCount !== 0 || r3.resolvedSinceLastRun.length !== 1) {
      throw new Error('Expected finding resolved and tracked in diff');
    }
    console.log(`${cssLabel()}: All post-edit CSS support hook self-tests PASSED.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--test')) { runSelfTest(); return; }

  const isJson = args.includes('--json');
  const full = args.includes('--full') || args.includes('--audit');
  const clearCache = args.includes('--clear-cache');
  const fileIdx = args.indexOf('--file');
  const explicitFile = fileIdx >= 0 ? args[fileIdx + 1] : null;
  const thresholdIdx = args.indexOf('--threshold');
  const threshold = thresholdIdx >= 0 && args[thresholdIdx + 1] ? Number(args[thresholdIdx + 1]) : DEFAULT_THRESHOLD;

  if (!process.stdin.isTTY && !full && !explicitFile && args.length === 0) {
    let rawText = '';
    try { rawText = fs.readFileSync(0, 'utf-8'); } catch { /* fallback: empty stdin */ }
    if (rawText.trim()) {
      /** @type {Record<string, any>} */
      let payload = {};
      try { payload = JSON.parse(rawText); } catch { /* fallback: invalid stdin JSON */ }
      const rootDir = String(payload.cwd || process.cwd());
      const rawPaths = [
        payload.filePath, payload.file_path, payload.path,
        payload.args?.Path, payload.args?.TargetFile, payload.args?.filePath, payload.args?.path,
        payload.tool_input?.file_path, payload.tool_input?.path
      ].filter(Boolean);
      const stateExists = fs.existsSync(path.join(rootDir, STATE_REL_PATH));
      const cssTargets = rawPaths.map(String).filter(isWebCssFile);
      if (cssTargets.length === 0 && (stateExists || !hasWebCssSurface(rootDir))) {
        console.log(JSON.stringify({ allowed: true }));
        return;
      }
      const report = auditWorkspaceCssIncremental(rootDir, { files: cssTargets, threshold });
      console.log(JSON.stringify({ allowed: true, message: report.userReportRequired ? formatReportText(report) : undefined }));
      return;
    }
  }

  const skipIdx = new Set();
  if (fileIdx >= 0) { skipIdx.add(fileIdx); skipIdx.add(fileIdx + 1); }
  if (thresholdIdx >= 0) { skipIdx.add(thresholdIdx); skipIdx.add(thresholdIdx + 1); }
  const targetDir = args.find((a, i) => !a.startsWith('-') && !skipIdx.has(i)) || process.cwd();
  const report = auditWorkspaceCssIncremental(targetDir, { files: explicitFile ? [explicitFile] : undefined, full, clearCache, threshold });
  if (isJson) console.log(JSON.stringify(report, null, 2));
  else console.log(formatReportText(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  runCli().catch(err => {
    console.error(`${cssLabel()} [CSS-SUPPORT ERROR]: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
