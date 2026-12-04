#!/usr/bin/env node
/**
 * ==============================================================================
 * PRE-COMMIT UI/UX STYLE & ANTI-AI-SLOP GUARD (preToolUse & git pre-commit)
 * ==============================================================================
 * Activates ONLY when the target project has a UI/UX surface.
 * Verifies every staged style/UI change before committing against:
 *   1. Strict Styling Governance (Tailwind/NativeWind policy)
 *   2. The 20 Prohibited Anti-AI-Slop Landing & UI Signals (zero exceptions)
 * ==============================================================================
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { getHookLabel } from './theme-loader.js';

const styleLabel = () => getHookLabel('policy');

const STYLE_UI_EXT_RE = /\.(?:css|scss|sass|less|tsx|jsx|vue|svelte|astro|html)$/i;
const CSS_ONLY_EXT_RE = /\.(?:css|scss|sass|less)$/i;
const MARKUP_EXT_RE = /\.(?:tsx|jsx|vue|svelte|astro|html)$/i;

const UI_DEPS = new Set([
  'react', 'react-dom', 'next', 'astro', 'vue', 'svelte', 'expo', 'react-native',
  'vite', 'tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss', 'nativewind',
  '@angular/core', 'solid-js', 'preact', '@tauri-apps/api'
]);

const UI_DIR_HINTS = [
  'apps/web', 'apps/landing', 'apps/mobile', 'apps/extension', 'apps/desktop',
  'src/components', 'src/pages', 'src/app', 'components', 'pages', 'app'
];

const IGNORE_SCAN_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.astro', '.expo', 'coverage', '.agents']);

/**
 * @typedef {Object} StyleFinding
 * @property {string} ruleId
 * @property {string} signal
 * @property {string} message
 * @property {number} [line]
 */

/** @param {string} filePath @returns {any | null} */
function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

/** @param {string} rootDir @returns {boolean} */
function hasUiDependencies(rootDir) {
  const pkg = readJsonSafe(path.join(rootDir, 'package.json'));
  if (!pkg) return false;
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  return Object.keys(deps).some((dep) => UI_DEPS.has(dep));
}

/**
 * Determines whether a project has a UI/UX surface.
 * @param {string} [rootDir]
 * @returns {boolean}
 */
export function hasUiSurface(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  if (hasUiDependencies(root)) return true;

  for (const rel of UI_DIR_HINTS) {
    if (fs.existsSync(path.join(root, rel))) return true;
  }

  for (const parent of ['apps', 'packages']) {
    const pDir = path.join(root, parent);
    if (!fs.existsSync(pDir) || !fs.statSync(pDir).isDirectory()) continue;
    for (const ent of fs.readdirSync(pDir, { withFileTypes: true })) {
      if (ent.isDirectory() && hasUiDependencies(path.join(pDir, ent.name))) return true;
    }
  }

  // Fallback: check top-level src/ or public/ for style/UI files
  for (const dir of ['src', 'public']) {
    const target = path.join(root, dir);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) continue;
    try {
      const entries = fs.readdirSync(target, { recursive: true });
      for (const entry of entries) {
        if (STYLE_UI_EXT_RE.test(String(entry))) return true;
      }
    } catch {
      /* ignore unreadable directory */
    }
  }

  return false;
}

/** @param {string} rootDir @returns {boolean} */
function isTailwindAllowed(rootDir) {
  if (process.env.ALLOW_TAILWIND === 'true') return true;
  const envPath = path.join(rootDir, '.agents', '.env');
  if (!fs.existsSync(envPath)) return false;
  try {
    return /^ALLOW_TAILWIND\s*=\s*true\b/m.test(fs.readFileSync(envPath, 'utf-8'));
  } catch {
    return false;
  }
}

/** @param {string} content @param {number} index @returns {number} */
function lineAt(content, index) {
  return content.slice(0, Math.max(0, index)).split(/\r?\n/).length;
}

/**
 * Checks a single style/UI file against Strict Styling Governance and the 20 Anti-AI-Slop signals.
 * @param {string} filePath
 * @param {string} content
 * @param {{ allowTailwind?: boolean }} [options]
 * @returns {{ passed: boolean, findings: StyleFinding[] }}
 */
export function checkStyleFile(filePath, content, options = {}) {
  const normalized = filePath.replace(/\\/g, '/');
  if (!STYLE_UI_EXT_RE.test(normalized)) {
    return { passed: true, findings: [] };
  }

  /** @type {StyleFinding[]} */
  const findings = [];
  const isCss = CSS_ONLY_EXT_RE.test(normalized);
  const isMarkup = MARKUP_EXT_RE.test(normalized);

  /** @param {string} ruleId @param {string} signal @param {RegExp} regex @param {string} message */
  const pushMatch = (ruleId, signal, regex, message) => {
    const match = regex.exec(content);
    if (match) {
      findings.push({ ruleId, signal, message, line: lineAt(content, match.index) });
    }
  };

  // Conditional Tailwind / NativeWind check
  if (!options.allowTailwind) {
    pushMatch(
      'STYLE-TAILWIND',
      'Governance',
      /@import\s+["']tailwindcss["']|@tailwind\s+(?:base|components|utilities)|from\s+["']nativewind["']/,
      'TailwindCSS/NativeWind detected without ALLOW_TAILWIND=true in .agents/.env.'
    );
  }

  // Signal 01: Arrows in buttons
  if (isMarkup) {
    pushMatch(
      'SLOP-01',
      'Arrows in buttons',
      /<(?:button|Button|a\b[^>]*class(?:Name)?=["'][^"']*\bbtn\b[^"']*["'])[^>]*>[\s\S]{0,200}?(?:→|->|ArrowRight|ChevronRight|arrow-right)/i,
      'Avoid arrows (→, ArrowRight, ChevronRight) inside CTA buttons.'
    );
  }

  // Signal 02: Middle dots between words
  if (isMarkup) {
    pushMatch(
      'SLOP-02',
      'Middle dots between words',
      /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]\s+[·•]\s+[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/,
      'Avoid decorative middle dots (· or •) separating words/attributes.'
    );
  }

  // Signal 03: Uppercase eyebrow labels above headings
  if (isMarkup) {
    pushMatch(
      'SLOP-03',
      'Uppercase eyebrow above title',
      /<(?:span|p|div)[^>]*class(?:Name)?=["'][^"']*\buppercase\b[^"']*(?:tracking-wider|tracking-widest|eyebrow|kicker)[^"']*["'][^>]*>[\s\S]{0,120}?<\/(?:span|p|div)>\s*<h[12]\b/i,
      'Avoid tiny uppercase eyebrow/kicker labels stacked above headings.'
    );
  }
  if (isCss) {
    pushMatch(
      'SLOP-03',
      'Uppercase eyebrow CSS',
      /\.(?:eyebrow|kicker)[^{]*\{[^}]*text-transform:\s*uppercase[^}]*letter-spacing:/is,
      'Avoid uppercase + wide letter-spacing eyebrow/kicker classes above titles.'
    );
  }

  // Signal 04: Cream backgrounds
  pushMatch(
    'SLOP-04',
    'Cream background',
    /(?:#(?:faf8f5|fbf9f5|fdfbf7|f5f2eb|faf7f2|fffdf7|f8f5f0|fdfaf5)\b|background(?:-color)?\s*:\s*(?:cream|ivory)\b)/i,
    'Avoid generic AI cream background colors; use canonical #F9FAFB or #0F1117.'
  );

  // Signal 05: Single italic word in heading
  if (isMarkup) {
    pushMatch(
      'SLOP-05',
      'Single italic word in heading',
      /<h[12]\b[^>]*>[^<]*<(?:em|i|span[^>]*class(?:Name)?=["'][^"']*\bitalic\b[^"']*["'])[^>]*>[^<\s]+<\/(?:em|i|span)>/i,
      'Avoid highlighting a single italic word inside <h1>/<h2>.'
    );
  }

  // Signal 06: Sparkle icons
  pushMatch(
    'SLOP-06',
    'Sparkle icons',
    /(?:lucide-sparkles|<\s*(?:Sparkles|Wand2)\b|data-lucide=["']sparkles["']|[✨✦✧])/,
    'Avoid sparkle/magic-wand icons (Sparkles, Wand2, ✨, ✦, ✧).'
  );

  // Signal 07: Card-itis (excessive .card containers)
  if (isMarkup) {
    const cardMatches = content.match(/\bclass(?:Name)?=["'][^"']*\bcard\b[^"']*["']/gi) || [];
    if (cardMatches.length >= 6) {
      findings.push({
        ruleId: 'SLOP-07',
        signal: 'Everything wrapped in cards',
        message: `Detected ${cardMatches.length} .card containers in one view; avoid wrapping everything in cards.`
      });
    }
  }

  // Signal 08: Phrase "sin esfuerzo" / "effortless"
  if (isMarkup) {
    pushMatch(
      'SLOP-08',
      'Phrase «sin esfuerzo» / effortless',
      /\b(?:sin\s+esfuerzo|effortless(?:ly)?)\b/i,
      'Avoid cliché phrase «sin esfuerzo» / «effortless».'
    );
  }

  // Signal 09: Numbered decorative sections
  if (isMarkup) {
    pushMatch(
      'SLOP-09',
      'Numbered decorative sections',
      /<(?:span|div)[^>]*class(?:Name)?=["'][^"']*(?:step-num|section-num|num-badge)[^"']*["'][^>]*>\s*0[1-9]\s*(?:\/)?\s*<\/(?:span|div)>/i,
      'Avoid decorative numbered section prefixes (01, 02, 03).'
    );
  }

  // Signal 10: Blinking green status dots
  if (isMarkup) {
    pushMatch(
      'SLOP-10',
      'Blinking green status dot',
      /<(?:span|div)[^>]*class(?:Name)?=["'][^"']*(?:animate-pulse|animate-ping)[^"']*(?:bg-(?:green|emerald)-|rounded-full)[^"']*["']/i,
      'Avoid blinking/pulsing green status dots.'
    );
  }
  if (isCss) {
    pushMatch(
      'SLOP-10',
      'Blinking green status dot CSS',
      /\.(?:status-dot|live-dot|pulse-dot)[^{]*\{[^}]*animation\s*:\s*[^;]*(?:pulse|ping|blink)/is,
      'Avoid blinking/pulsing status-dot CSS animations.'
    );
  }

  // Signal 11: Blurred glows behind title
  pushMatch(
    'SLOP-11',
    'Blurred glow behind title',
    /(?:blur-3xl[^>]*bg-gradient-|hero-glow|title-glow|backdrop-glow)/i,
    'Avoid blurred gradient glow blobs behind hero titles.'
  );

  // Signal 12: Instrument Serif font
  pushMatch(
    'SLOP-12',
    'Instrument Serif font',
    /Instrument[\s+_-]?Serif/i,
    'Avoid the overused AI default font "Instrument Serif".'
  );

  // Signal 13: Colored left borders
  pushMatch(
    'SLOP-13',
    'Colored left border',
    /(?:\bborder-l-[248]\s+border-(?:blue|indigo|purple|violet|emerald|green|amber|rose|cyan|teal|primary|accent)-|border-left\s*:\s*[2-9]px\s+solid\s+(?:#|rgb|var\(--))/i,
    'Avoid decorative colored left borders on cards/callouts.'
  );

  // Signal 14: Three icon-cards in a row
  if (isMarkup) {
    pushMatch(
      'SLOP-14',
      'Three icon-cards in a row',
      /grid-cols-(?:1\s+md:)?3[^>]*>[\s\S]{0,600}?(?:class(?:Name)?=["'][^"']*card[^"']*["']|icon-box)/i,
      'Avoid generic 3-column icon-card feature rows.'
    );
  }

  // Signal 15: Pills above title
  if (isMarkup) {
    pushMatch(
      'SLOP-15',
      'Pill above title',
      /<(?:span|div|a)[^>]*class(?:Name)?=["'][^"']*(?:rounded-full|pill|hero-badge)[^"']*["'][^>]*>[\s\S]{0,120}?<\/(?:span|div|a)>\s*<h1\b/i,
      'Avoid pill badges stacked directly above <h1>.'
    );
  }

  // Signal 16: Word "transforma" / "transform your"
  if (isMarkup) {
    pushMatch(
      'SLOP-16',
      'Word «transforma»',
      /\b(?:transforma(?:\s+tu)?|transform\s+your)\b/i,
      'Avoid generic AI filler word «transforma» / «transform your».'
    );
  }

  // Signal 17: Invented / placeholder data
  if (isMarkup) {
    pushMatch(
      'SLOP-17',
      'Invented or placeholder data',
      /\b(?:jane\s+doe|john\s+doe|lorem\s+ipsum|acme\s+corp|99\.9%\s+uptime|10,000\+\s+(?:users|teams|usuarios))\b/i,
      'Avoid invented vanity metrics or placeholder names (Jane Doe, Acme, Lorem ipsum).'
    );
  }

  // Signal 18: Two-word staccato taglines
  if (isMarkup) {
    pushMatch(
      'SLOP-18',
      'Two-word staccato tagline',
      /<(?:h[12]|p)[^>]*>\s*(?:Zero friction|Build faster|Ship smarter|Scale effortlessly|Sin límites|Más rápido|Cero fricción)\.?\s*<\/(?:h[12]|p)>/i,
      'Avoid hollow two-word AI taglines.'
    );
  }

  // Signal 19: Scroll-reveal sections
  pushMatch(
    'SLOP-19',
    'Scroll-reveal sections',
    /(?:\bwhileInView\s*=|\bdata-aos\s*=|\bscroll-reveal\b)/,
    'Avoid scroll-reveal animations (whileInView, data-aos, scroll-reveal) hiding sections until scroll.'
  );

  // Signal 20: Dotted backgrounds
  pushMatch(
    'SLOP-20',
    'Dotted background',
    /(?:radial-gradient\(\s*circle[^)]*\)\s*;\s*background-size|\bbg-dot-pattern\b|\bdot-grid-bg\b)/is,
    'Avoid dotted grid backgrounds (radial-gradient circle dot matrices).'
  );

  return { passed: findings.length === 0, findings };
}

/**
 * Recursively collects style/UI files under rootDir.
 * @param {string} rootDir
 * @returns {string[]}
 */
function collectUiFiles(rootDir) {
  /** @type {string[]} */
  const results = [];
  /** @param {string} dir */
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (IGNORE_SCAN_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && STYLE_UI_EXT_RE.test(ent.name)) results.push(full);
    }
  };
  walk(rootDir);
  return results;
}

/** @param {string} rootDir @returns {string[]} */
function getStagedUiFiles(rootDir) {
  try {
    const out = execFileSync('git', ['-C', rootDir, 'diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf-8' });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && STYLE_UI_EXT_RE.test(line))
      .map((line) => path.resolve(rootDir, line))
      .filter((full) => fs.existsSync(full));
  } catch {
    return [];
  }
}

/** @returns {boolean} */
function runSelfTest() {
  let ok = true;
  /** @param {boolean} cond @param {string} msg */
  const assert = (cond, msg) => {
    if (!cond) {
      console.error(`[FAIL] ${msg}`);
      ok = false;
    }
  };

  // 1. Non-UI project detection skips
  const tmpNonUi = fs.mkdtempSync(path.join(os.tmpdir(), 'style-guard-nonui-'));
  fs.writeFileSync(path.join(tmpNonUi, 'package.json'), JSON.stringify({ name: 'cli-only', dependencies: { zod: '^3.0.0' } }));
  assert(!hasUiSurface(tmpNonUi), 'Non-UI project should return hasUiSurface=false');
  fs.rmSync(tmpNonUi, { recursive: true, force: true });

  // 2. UI project detection triggers
  const tmpUi = fs.mkdtempSync(path.join(os.tmpdir(), 'style-guard-ui-'));
  fs.writeFileSync(path.join(tmpUi, 'package.json'), JSON.stringify({ name: 'web-app', dependencies: { next: '^15.0.0', react: '^19.0.0' } }));
  assert(hasUiSurface(tmpUi), 'Next.js project should return hasUiSurface=true');
  fs.rmSync(tmpUi, { recursive: true, force: true });

  // 3. Anti-AI-Slop violations caught
  const badCss = `
    body { background-color: #FAF8F5; font-family: 'Instrument Serif', serif; }
    .dots { background-image: radial-gradient(circle, #ccc 1px, transparent 1px); background-size: 16px 16px; }
    .card { border-left: 4px solid #3b82f6; }
  `;
  const cssRes = checkStyleFile('src/styles/landing.css', badCss);
  assert(!cssRes.passed, 'Bad CSS should fail');
  assert(cssRes.findings.some((f) => f.ruleId === 'SLOP-04'), 'Should catch cream background');
  assert(cssRes.findings.some((f) => f.ruleId === 'SLOP-12'), 'Should catch Instrument Serif');
  assert(cssRes.findings.some((f) => f.ruleId === 'SLOP-20'), 'Should catch dotted background');
  assert(cssRes.findings.some((f) => f.ruleId === 'SLOP-13'), 'Should catch colored left border');

  const badTsx = `
    export function Hero() {
      return (
        <section whileInView={{ opacity: 1 }}>
          <span className="rounded-full">New Release</span>
          <h1>Build <em>faster</em> today</h1>
          <p>Gestiona todo sin esfuerzo y transforma tu equipo · Rápido · Seguro</p>
          <button>Comenzar <ArrowRight /></button>
          <Sparkles />
          <span className="animate-pulse bg-green-500 rounded-full w-2 h-2" />
        </section>
      );
    }
  `;
  const tsxRes = checkStyleFile('src/components/Hero.tsx', badTsx);
  assert(!tsxRes.passed, 'Bad TSX should fail');
  for (const id of ['SLOP-01', 'SLOP-02', 'SLOP-05', 'SLOP-06', 'SLOP-08', 'SLOP-10', 'SLOP-15', 'SLOP-16', 'SLOP-19']) {
    assert(tsxRes.findings.some((f) => f.ruleId === id), `Should catch ${id}`);
  }

  // 4. Clean CSS & TSX passes
  const cleanCss = `
    .page { background-color: #F9FAFB; color: #0F1117; font-family: Inter, system-ui, sans-serif; }
    .cta { background-color: #14532D; color: #FFFFFF; }
  `;
  assert(checkStyleFile('src/styles/Hero.module.css', cleanCss).passed, 'Clean CSS Module should pass');

  const cleanTsx = `
    export function Hero() {
      return (
        <main>
          <h1>Plataforma clínica para gestión de turnos</h1>
          <p>Agenda citas y registra historiales médicos con trazabilidad completa.</p>
          <button type="button">Solicitar acceso</button>
        </main>
      );
    }
  `;
  assert(checkStyleFile('src/components/Hero.tsx', cleanTsx).passed, 'Clean TSX should pass');

  return ok;
}

/**
 * Audits a list of files and returns exit code (0 = pass, 1 = fail).
 * @param {string[]} files
 * @param {string} rootDir
 * @returns {number}
 */
function auditFiles(files, rootDir) {
  if (!hasUiSurface(rootDir)) {
    console.log(`${styleLabel()} No UI/UX surface detected — skipping style checks.`);
    return 0;
  }

  const allowTailwind = isTailwindAllowed(rootDir);
  let violations = 0;

  for (const file of files) {
    if (!STYLE_UI_EXT_RE.test(file) || !fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf-8');
    const res = checkStyleFile(file, content, { allowTailwind });
    if (!res.passed) {
      for (const f of res.findings) {
        violations++;
        const rel = path.relative(rootDir, file) || file;
        const loc = f.line ? `:${f.line}` : '';
        console.error(`${styleLabel()} [${f.ruleId}] ${rel}${loc} (${f.signal}): ${f.message}`);
      }
    }
  }

  if (violations > 0) {
    console.error(`${styleLabel()} Blocked: ${violations} style / Anti-AI-Slop violation(s) found (zero exceptions).`);
    return 1;
  }

  if (files.some((f) => STYLE_UI_EXT_RE.test(f))) {
    console.log(`${styleLabel()} Style & Anti-AI-Slop check PASSED.`);
  }
  return 0;
}

function main() {
  const args = process.argv.slice(2);
  const rootDir = process.cwd();

  if (args.includes('--test')) {
    const ok = runSelfTest();
    if (ok) console.log(`${styleLabel()} pre-commit-style-guard self-tests PASSED.`);
    process.exit(ok ? 0 : 1);
  }

  if (args.includes('--staged')) {
    if (!hasUiSurface(rootDir)) {
      console.log(`${styleLabel()} No UI/UX surface detected — skipping staged style check.`);
      process.exit(0);
    }
    const staged = getStagedUiFiles(rootDir);
    process.exit(auditFiles(staged, rootDir));
  }

  const auditIdx = args.indexOf('--audit');
  if (auditIdx !== -1) {
    const targetDir = path.resolve(args[auditIdx + 1] && !args[auditIdx + 1].startsWith('--') ? args[auditIdx + 1] : rootDir);
    const noExit = args.includes('--no-exit');
    if (!hasUiSurface(targetDir)) {
      console.log(`${styleLabel()} No UI/UX surface detected in ${targetDir} — skipping.`);
      process.exit(0);
    }
    const files = collectUiFiles(targetDir);
    const code = auditFiles(files, targetDir);
    process.exit(noExit ? 0 : code);
  }

  if (args.length > 0) {
    const resolved = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(rootDir, a));
    process.exit(auditFiles(resolved, rootDir));
  }

  // preToolUse hook stdin mode
  try {
    const raw = fs.readFileSync(0, 'utf-8').trim();
    if (!raw) process.exit(0);
    const payload = JSON.parse(raw);
    const cmd = String(payload?.tool_input?.command || payload?.command || '');
    if (/\bgit\s+commit\b/.test(cmd) && hasUiSurface(rootDir)) {
      const staged = getStagedUiFiles(rootDir);
      process.exit(auditFiles(staged, rootDir));
    }
  } catch {
    /* ignore non-JSON stdin */
  }
  process.exit(0);
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isEntrypoint) {
  main();
}
