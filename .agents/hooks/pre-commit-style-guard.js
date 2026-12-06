#!/usr/bin/env node
/**
 * ==============================================================================
 * PRE-COMMIT UI/UX STYLE & ANTI-AI-SLOP GUARD (preToolUse & git pre-commit)
 * ==============================================================================
 * Activates ONLY when the target project has a UI/UX surface.
 * Enforces Strict Styling Governance and the 20 Anti-AI-Slop Signals via a
 * declarative SLOP_RULES table integrated with Rule Packs and DISABLED_RULES.
 * ==============================================================================
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { getHookLabel } from './theme-loader.js';
import {
  isDirectExecution,
  loadEffectivePolicy,
  isRuleActive,
  hasUiSurface,
  normalizeHookPayload,
  formatHookOutput
} from './policy-loader.js';

export { hasUiSurface };

const styleLabel = () => getHookLabel('policy');
const STYLE_UI_EXT_RE = /\.(?:css|scss|sass|less|tsx|jsx|vue|svelte|astro|html)$/i;
const CSS_ONLY_EXT_RE = /\.(?:css|scss|sass|less)$/i;
const MARKUP_EXT_RE = /\.(?:tsx|jsx|vue|svelte|astro|html)$/i;
const IGNORE_SCAN_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.astro', '.expo', 'coverage', '.agents']);

/**
 * @typedef {Object} StyleFinding
 * @property {string} ruleId
 * @property {string} signal
 * @property {string} message
 * @property {number} [line]
 */

/** @type {Array<{ id: string, scope: 'all' | 'markup' | 'css', signal: string, regex: RegExp, message: string }>} */
export const SLOP_RULES = [
  { id: 'STYLE-TAILWIND', scope: 'all', signal: 'Governance', regex: /@import\s+["']tailwindcss["']|@tailwind\s+(?:base|components|utilities)|from\s+["']nativewind["']/, message: 'TailwindCSS/NativeWind detected without ALLOW_TAILWIND=true in .agents/.env.' },
  { id: 'SLOP-01', scope: 'markup', signal: 'Arrows in buttons', regex: /<(?:button|Button|a\b[^>]*class(?:Name)?=["'][^"']*\bbtn\b[^"']*["'])[^>]*>[\s\S]{0,200}?(?:→|->|ArrowRight|ChevronRight|arrow-right)/i, message: 'Avoid arrows (→, ArrowRight, ChevronRight) inside CTA buttons.' },
  { id: 'SLOP-02', scope: 'markup', signal: 'Middle dots between words', regex: /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]\s+[·•]\s+[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/, message: 'Avoid decorative middle dots (· or •) separating words/attributes.' },
  { id: 'SLOP-03', scope: 'markup', signal: 'Uppercase eyebrow above title', regex: /<(?:span|p|div)[^>]*class(?:Name)?=["'][^"']*\buppercase\b[^"']*(?:tracking-wider|tracking-widest|eyebrow|kicker)[^"']*["'][^>]*>[\s\S]{0,120}?<\/(?:span|p|div)>\s*<h[12]\b/i, message: 'Avoid tiny uppercase eyebrow/kicker labels stacked above headings.' },
  { id: 'SLOP-03', scope: 'css', signal: 'Uppercase eyebrow CSS', regex: /\.(?:eyebrow|kicker)[^{]*\{[^}]*text-transform:\s*uppercase[^}]*letter-spacing:/is, message: 'Avoid uppercase + wide letter-spacing eyebrow/kicker classes above titles.' },
  { id: 'SLOP-04', scope: 'all', signal: 'Cream background', regex: /(?:#(?:faf8f5|fbf9f5|fdfbf7|f5f2eb|faf7f2|fffdf7|f8f5f0|fdfaf5)\b|background(?:-color)?\s*:\s*(?:cream|ivory)\b)/i, message: 'Avoid generic AI cream background colors; use canonical #F9FAFB or #0F1117.' },
  { id: 'SLOP-05', scope: 'markup', signal: 'Single italic word in heading', regex: /<h[12]\b[^>]*>[^<]*<(?:em|i|span[^>]*class(?:Name)?=["'][^"']*\bitalic\b[^"']*["'])[^>]*>[^<\s]+<\/(?:em|i|span)>/i, message: 'Avoid highlighting a single italic word inside <h1>/<h2>.' },
  { id: 'SLOP-06', scope: 'all', signal: 'Sparkle icons', regex: /(?:lucide-sparkles|<\s*(?:Sparkles|Wand2)\b|data-lucide=["']sparkles["']|[✨✦✧])/, message: 'Avoid sparkle/magic-wand icons (Sparkles, Wand2, ✨, ✦, ✧).' },
  { id: 'SLOP-08', scope: 'markup', signal: 'Phrase «sin esfuerzo» / effortless', regex: /\b(?:sin\s+esfuerzo|effortless(?:ly)?)\b/i, message: 'Avoid cliché phrase «sin esfuerzo» / «effortless».' },
  { id: 'SLOP-09', scope: 'markup', signal: 'Numbered decorative sections', regex: /<(?:span|div)[^>]*class(?:Name)?=["'][^"']*(?:step-num|section-num|num-badge)[^"']*["'][^>]*>\s*0[1-9]\s*(?:\/)?\s*<\/(?:span|div)>/i, message: 'Avoid decorative numbered section prefixes (01, 02, 03).' },
  { id: 'SLOP-10', scope: 'markup', signal: 'Blinking green status dot', regex: /<(?:span|div)[^>]*class(?:Name)?=["'][^"']*(?:animate-pulse|animate-ping)[^"']*(?:bg-(?:green|emerald)-|rounded-full)[^"']*["']/i, message: 'Avoid blinking/pulsing green status dots.' },
  { id: 'SLOP-10', scope: 'css', signal: 'Blinking green status dot CSS', regex: /\.(?:status-dot|live-dot|pulse-dot)[^{]*\{[^}]*animation\s*:\s*[^;]*(?:pulse|ping|blink)/is, message: 'Avoid blinking/pulsing status-dot CSS animations.' },
  { id: 'SLOP-11', scope: 'all', signal: 'Blurred glow behind title', regex: /(?:blur-3xl[^>]*bg-gradient-|hero-glow|title-glow|backdrop-glow)/i, message: 'Avoid blurred gradient glow blobs behind hero titles.' },
  { id: 'SLOP-12', scope: 'all', signal: 'Instrument Serif font', regex: /Instrument[\s+_-]?Serif/i, message: 'Avoid the overused AI default font "Instrument Serif".' },
  { id: 'SLOP-13', scope: 'all', signal: 'Colored left border', regex: /(?:\bborder-l-[248]\s+border-(?:blue|indigo|purple|violet|emerald|green|amber|rose|cyan|teal|primary|accent)-|border-left\s*:\s*[2-9]px\s+solid\s+(?:#|rgb|var\(--))/i, message: 'Avoid decorative colored left borders on cards/callouts.' },
  { id: 'SLOP-14', scope: 'markup', signal: 'Three icon-cards in a row', regex: /grid-cols-(?:1\s+md:)?3[^>]*>[\s\S]{0,600}?(?:class(?:Name)?=["'][^"']*card[^"']*["']|icon-box)/i, message: 'Avoid generic 3-column icon-card feature rows.' },
  { id: 'SLOP-15', scope: 'markup', signal: 'Pill above title', regex: /<(?:span|div|a)[^>]*class(?:Name)?=["'][^"']*(?:rounded-full|pill|hero-badge)[^"']*["'][^>]*>[\s\S]{0,120}?<\/(?:span|div|a)>\s*<h1\b/i, message: 'Avoid pill badges stacked directly above <h1>.' },
  { id: 'SLOP-16', scope: 'markup', signal: 'Word «transforma»', regex: /\b(?:transforma(?:\s+tu)?|transform\s+your)\b/i, message: 'Avoid generic AI filler word «transforma» / «transform your».' },
  { id: 'SLOP-17', scope: 'markup', signal: 'Invented or placeholder data', regex: /\b(?:jane\s+doe|john\s+doe|lorem\s+ipsum|acme\s+corp|99\.9%\s+uptime|10,000\+\s+(?:users|teams|usuarios))\b/i, message: 'Avoid invented vanity metrics or placeholder names (Jane Doe, Acme, Lorem ipsum).' },
  { id: 'SLOP-18', scope: 'markup', signal: 'Two-word staccato tagline', regex: /<(?:h[12]|p)[^>]*>\s*(?:Zero friction|Build faster|Ship smarter|Scale effortlessly|Sin límites|Más rápido|Cero fricción)\.?\s*<\/(?:h[12]|p)>/i, message: 'Avoid hollow two-word AI taglines.' },
  { id: 'SLOP-19', scope: 'all', signal: 'Scroll-reveal sections', regex: /(?:\bwhileInView\s*=|\bdata-aos\s*=|\bscroll-reveal\b)/, message: 'Avoid scroll-reveal animations (whileInView, data-aos, scroll-reveal) hiding sections until scroll.' },
  { id: 'SLOP-20', scope: 'all', signal: 'Dotted background', regex: /(?:radial-gradient\(\s*circle[^)]*\)\s*;\s*background-size|\bbg-dot-pattern\b|\bdot-grid-bg\b)/is, message: 'Avoid dotted grid backgrounds (radial-gradient circle dot matrices).' }
];

/** @param {string} content @param {number} index @returns {number} */
function lineAt(content, index) {
  return content.slice(0, Math.max(0, index)).split(/\r?\n/).length;
}

/**
 * Checks a single style/UI file against Strict Styling Governance and the 20 Anti-AI-Slop signals.
 * @param {string} filePath
 * @param {string} content
 * @param {{ allowTailwind?: boolean, rootDir?: string, rulePacks?: string[], disabledRules?: string[] }} [options]
 * @returns {{ passed: boolean, findings: StyleFinding[] }}
 */
export function checkStyleFile(filePath, content, options = {}) {
  const normalized = filePath.replace(/\\/g, '/');
  if (!STYLE_UI_EXT_RE.test(normalized)) return { passed: true, findings: [] };

  const policy = loadEffectivePolicy(options.rootDir || process.cwd(), {
    allowTailwind: options.allowTailwind,
    rulePacks: options.rulePacks,
    disabledRules: options.disabledRules
  });

  const isCss = CSS_ONLY_EXT_RE.test(normalized);
  const isMarkup = MARKUP_EXT_RE.test(normalized);
  /** @type {StyleFinding[]} */
  const findings = [];

  for (const rule of SLOP_RULES) {
    if (rule.id === 'STYLE-TAILWIND' && policy.allowTailwind) continue;
    if (!isRuleActive(rule.id, policy, 'ui-slop')) continue;
    if (rule.scope === 'markup' && !isMarkup) continue;
    if (rule.scope === 'css' && !isCss) continue;
    const match = rule.regex.exec(content);
    if (match) findings.push({ ruleId: rule.id, signal: rule.signal, message: rule.message, line: lineAt(content, match.index) });
  }

  if (isMarkup && isRuleActive('SLOP-07', policy, 'ui-slop')) {
    const cardMatches = content.match(/\bclass(?:Name)?=["'][^"']*\bcard\b[^"']*["']/gi) || [];
    if (cardMatches.length >= 6) {
      findings.push({ ruleId: 'SLOP-07', signal: 'Everything wrapped in cards', message: `Detected ${cardMatches.length} .card containers in one view; avoid wrapping everything in cards.` });
    }
  }

  return { passed: findings.length === 0, findings };
}

/** @param {string} rootDir @returns {string[]} */
function collectUiFiles(rootDir) {
  /** @type {string[]} */
  const results = [];
  /** @param {string} dir */
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch { /* fallback: unreadable directory skipped */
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
    return out.split(/\r?\n/).map(l => l.trim()).filter(l => l && STYLE_UI_EXT_RE.test(l)).map(l => path.resolve(rootDir, l)).filter(f => fs.existsSync(f));
  } catch { /* fallback: not a git worktree */
    return [];
  }
}

/** @returns {boolean} */
function runSelfTest() {
  let ok = true;
  /** @param {boolean} cond @param {string} msg */
  const assert = (cond, msg) => { if (!cond) { console.error(`[FAIL] ${msg}`); ok = false; } };

  const tmpNonUi = fs.mkdtempSync(path.join(os.tmpdir(), 'style-guard-nonui-'));
  fs.writeFileSync(path.join(tmpNonUi, 'package.json'), JSON.stringify({ name: 'cli-only', dependencies: { zod: '^3.0.0' } }));
  assert(!hasUiSurface(tmpNonUi), 'Non-UI project should return hasUiSurface=false');
  fs.rmSync(tmpNonUi, { recursive: true, force: true });

  const tmpUi = fs.mkdtempSync(path.join(os.tmpdir(), 'style-guard-ui-'));
  fs.writeFileSync(path.join(tmpUi, 'package.json'), JSON.stringify({ name: 'web-app', dependencies: { next: '^15.0.0', react: '^19.0.0' } }));
  assert(hasUiSurface(tmpUi), 'Next.js project should return hasUiSurface=true');
  fs.rmSync(tmpUi, { recursive: true, force: true });

  const cssRes = checkStyleFile('src/styles/landing.css', `body { background-color: #FAF8F5; font-family: 'Instrument Serif', serif; }\n.dots { background-image: radial-gradient(circle, #ccc 1px, transparent 1px); background-size: 16px 16px; }\n.card { border-left: 4px solid #3b82f6; }`);
  assert(!cssRes.passed && ['SLOP-04', 'SLOP-12', 'SLOP-20', 'SLOP-13'].every(id => cssRes.findings.some(f => f.ruleId === id)), 'Bad CSS should catch SLOP-04/12/13/20');

  const tsxRes = checkStyleFile('src/components/Hero.tsx', `<section whileInView={{ opacity: 1 }}><span className="rounded-full">New</span><h1>Build <em>faster</em></h1><p>Gestiona todo sin esfuerzo y transforma tu equipo · Rápido · Seguro</p><button>Go <ArrowRight /></button><Sparkles /><span className="animate-pulse bg-green-500 rounded-full" /></section>`);
  assert(!tsxRes.passed && ['SLOP-01', 'SLOP-02', 'SLOP-05', 'SLOP-06', 'SLOP-08', 'SLOP-10', 'SLOP-15', 'SLOP-16', 'SLOP-19'].every(id => tsxRes.findings.some(f => f.ruleId === id)), 'Bad TSX should catch Anti-AI-Slop');

  assert(checkStyleFile('src/styles/Hero.module.css', `.page { background-color: #F9FAFB; color: #0F1117; font-family: Inter, system-ui, sans-serif; }`).passed, 'Clean CSS Module should pass');
  assert(checkStyleFile('src/components/Hero.tsx', `<main><h1>Plataforma clínica</h1><p>Agenda turnos con trazabilidad.</p><button type="button">Solicitar</button></main>`).passed, 'Clean TSX should pass');
  return ok;
}

/** @param {string[]} files @param {string} rootDir @returns {number} */
function auditFiles(files, rootDir) {
  if (!hasUiSurface(rootDir)) {
    console.log(`${styleLabel()} No UI/UX surface detected — skipping style checks.`);
    return 0;
  }
  const allowTailwind = loadEffectivePolicy(rootDir).allowTailwind;
  let violations = 0;
  for (const file of files) {
    if (!STYLE_UI_EXT_RE.test(file) || !fs.existsSync(file)) continue;
    const res = checkStyleFile(file, fs.readFileSync(file, 'utf-8'), { allowTailwind, rootDir });
    if (res.passed) continue;
    for (const f of res.findings) {
      violations++;
      console.error(`${styleLabel()} [${f.ruleId}] ${path.relative(rootDir, file) || file}${f.line ? `:${f.line}` : ''} (${f.signal}): ${f.message}`);
    }
  }
  if (violations > 0) {
    console.error(`${styleLabel()} Blocked: ${violations} style / Anti-AI-Slop violation(s) found (zero exceptions).`);
    return 1;
  }
  if (files.some(f => STYLE_UI_EXT_RE.test(f))) console.log(`${styleLabel()} Style & Anti-AI-Slop check PASSED.`);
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
    process.exit(hasUiSurface(rootDir) ? auditFiles(getStagedUiFiles(rootDir), rootDir) : 0);
  }
  const auditIdx = args.indexOf('--audit');
  if (auditIdx !== -1) {
    const targetDir = path.resolve(args[auditIdx + 1] && !args[auditIdx + 1].startsWith('--') ? args[auditIdx + 1] : rootDir);
    const code = hasUiSurface(targetDir) ? auditFiles(collectUiFiles(targetDir), targetDir) : 0;
    process.exit(args.includes('--no-exit') ? 0 : code);
  }
  if (args.length > 0) {
    process.exit(auditFiles(args.filter(a => !a.startsWith('--')).map(a => path.resolve(rootDir, a)), rootDir));
  }
  try {
    const raw = fs.readFileSync(0, 'utf-8').trim();
    if (raw) {
      const norm = normalizeHookPayload(JSON.parse(raw));
      if (norm.kind === 'shell' && /\bgit\s+commit\b/.test(norm.command) && hasUiSurface(norm.cwd || rootDir)) {
        const failed = auditFiles(getStagedUiFiles(norm.cwd || rootDir), norm.cwd || rootDir) !== 0;
        const out = formatHookOutput(failed ? { allowed: false, reason: `${styleLabel()}: Anti-AI-Slop or styling policy violations staged.` } : { allowed: true });
        if (out.stderr) console.error(out.stderr);
        console.log(out.json);
        process.exit(out.exitCode);
      }
    }
  } catch { /* fallback: non-JSON stdin treated as allow */ }
  process.exit(0);
}

if (isDirectExecution(import.meta.url)) main();
