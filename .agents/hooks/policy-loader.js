#!/usr/bin/env node
/**
 * ==============================================================================
 * ZERO-DEPENDENCY POLICY LOADER & CROSS-PLATFORM PRIMITIVES
 * ==============================================================================
 * Shared self-contained primitives for STNG hooks and ISS-Enterprise CLI:
 * 1. Effective policy resolution (manifest -> project-context -> .env -> env)
 * 2. Cross-platform PATH binary lookup (Linux, macOS, Windows)
 * 3. Direct-execution guard via fileURLToPath
 * 4. Centralized Node.js CVE baseline verification
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * Checks whether the current ES module was invoked directly as CLI entrypoint.
 * @param {string} importMetaUrl
 * @returns {boolean}
 */
export function isDirectExecution(importMetaUrl) {
  if (!process.argv[1] || !importMetaUrl) return false;
  try {
    const argvPath = path.resolve(process.argv[1]);
    const metaPath = path.resolve(fileURLToPath(importMetaUrl));
    if (argvPath === metaPath) return true;
    return fs.realpathSync(argvPath) === fs.realpathSync(metaPath);
  } catch { /* fallback: invalid file URL or inaccessible path */
    return false;
  }
}

/**
 * Cross-platform binary lookup on PATH without spawning `which`.
 * @param {string} binaryName
 * @returns {string | null}
 */
export function findBinaryOnPath(binaryName) {
  const name = String(binaryName || '').trim();
  if (!name) return null;

  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const isWin = process.platform === 'win32';
  const exts = isWin
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, isWin && !name.toLowerCase().endsWith(ext.toLowerCase()) ? `${name}${ext}` : name);
      try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile()) continue;
        if (!isWin) {
          fs.accessSync(candidate, fs.constants.X_OK);
        }
        return candidate;
      } catch { /* fallback: not found or not executable in this PATH entry */ }
    }
  }
  return null;
}

/**
 * Parses a key=value .env file into a plain dictionary.
 * @param {string} envPath
 * @returns {Record<string, string>}
 */
export function parseDotEnvFile(envPath) {
  /** @type {Record<string, string>} */
  const map = {};
  if (!envPath || !fs.existsSync(envPath)) return map;
  try {
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      map[key] = val;
    }
  } catch { /* fallback: unreadable .env file */ }
  return map;
}

/** @param {string} filePath @returns {Record<string, any> | null} */
function readJsonObject(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { /* fallback: invalid JSON treated as absent */
    return null;
  }
}

/** @param {unknown} val @returns {'standard' | 'strict' | 'fast-track' | null} */
function normalizeRigidity(val) {
  if (typeof val !== 'string' || !val.trim()) return null;
  const v = val.toLowerCase();
  if (/strict|estricto|parano/i.test(v)) return 'strict';
  if (/fast.?track|agil|ágil/i.test(v)) return 'fast-track';
  if (/standard|moderado/i.test(v)) return 'standard';
  return null;
}

/** @param {unknown} val @returns {boolean | null} */
function parseBoolFlag(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val !== 'string' || !val.trim()) return null;
  const v = val.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return null;
}

/**
 * Resolves effective governance policy with deterministic precedence:
 * overrides > process.env > governance.manifest.json > project-context.json > .agents/.env > defaults.
 * @param {string} [rootDir]
 * @param {{ rigidity?: string, allowTailwind?: boolean, theme?: string, autoUpdate?: boolean }} [overrides]
 * @returns {{
 *   rigidity: 'standard' | 'strict' | 'fast-track',
 *   allowTailwind: boolean,
 *   theme: string,
 *   autoUpdate: boolean,
 *   source: string
 * }}
 */
export function loadEffectivePolicy(rootDir = process.cwd(), overrides = {}) {
  const root = path.resolve(rootDir);
  const manifest = readJsonObject(path.join(root, '.agents', 'governance.manifest.json'));
  const context = readJsonObject(path.join(root, '.agents', 'project-context.json'));
  const dotEnv = parseDotEnvFile(path.join(root, '.agents', '.env'));

  const source = manifest
    ? '.agents/governance.manifest.json'
    : context
      ? '.agents/project-context.json'
      : Object.keys(dotEnv).length > 0
        ? '.agents/.env'
        : 'defaults';

  const rigidity =
    normalizeRigidity(overrides.rigidity) ||
    normalizeRigidity(process.env.SHIELD_RIGIDITY) ||
    normalizeRigidity(manifest?.governance?.rigidity) ||
    normalizeRigidity(context?.shieldRigidity) ||
    normalizeRigidity(dotEnv.SHIELD_RIGIDITY) ||
    'standard';

  const ctxAllowTailwind = typeof context?.stylingStrategy === 'string'
    ? /tailwind|mixed|nativewind/i.test(context.stylingStrategy)
    : null;

  const allowTailwind =
    parseBoolFlag(overrides.allowTailwind) ??
    parseBoolFlag(process.env.ALLOW_TAILWIND) ??
    parseBoolFlag(manifest?.stack?.allowTailwind) ??
    ctxAllowTailwind ??
    parseBoolFlag(dotEnv.ALLOW_TAILWIND) ??
    false;

  const theme =
    (typeof overrides.theme === 'string' && overrides.theme.trim()) ||
    (process.env.AGENT_THEME || '').trim() ||
    (typeof manifest?.governance?.theme === 'string' && manifest.governance.theme.trim()) ||
    (typeof context?.theme === 'string' && context.theme.trim()) ||
    (dotEnv.AGENT_THEME || '').trim() ||
    'standard';

  const autoUpdate =
    parseBoolFlag(overrides.autoUpdate) ??
    parseBoolFlag(process.env.AUTO_UPDATE) ??
    parseBoolFlag(manifest?.governance?.autoUpdate) ??
    parseBoolFlag(dotEnv.AUTO_UPDATE) ??
    true;

  return { rigidity, allowTailwind, theme: theme.toLowerCase(), autoUpdate, source };
}

/**
 * Evaluates host Node.js version against known security CVE baselines.
 * @param {string} [versionStr]
 * @returns {{ ok: boolean, status: 'PASS' | 'WARNING' | 'FAIL' | 'NOT_VERIFIED', version: string, details: string }}
 */
export function checkNodeCveBaseline(versionStr = process.version) {
  const clean = String(versionStr || process.version).replace(/^v/i, '');
  const [major, minor, patch] = clean.split('.').map(n => parseInt(n, 10) || 0);

  if (major < 18) {
    return {
      ok: false,
      status: 'FAIL',
      version: `v${clean}`,
      details: `Host Node.js runtime (v${clean}) is end-of-life (< v18). Upgrade immediately.`
    };
  }

  const belowCve =
    (major === 18 && (minor < 20 || (minor === 20 && patch < 4))) ||
    (major === 20 && (minor < 15 || (minor === 15 && patch < 1))) ||
    (major === 22 && (minor < 4 || (minor === 4 && patch < 1)));

  if (belowCve) {
    return {
      ok: false,
      status: 'WARNING',
      version: `v${clean}`,
      details: `Host Node.js runtime (v${clean}) is below recommended CVE baseline. Consider updating.`
    };
  }

  if ([18, 20, 22, 24].includes(major)) {
    return {
      ok: true,
      status: 'PASS',
      version: `v${clean}`,
      details: `Host Node.js runtime (v${clean}) satisfies security baseline.`
    };
  }

  return {
    ok: true,
    status: 'NOT_VERIFIED',
    version: `v${clean}`,
    details: `Host Node.js runtime (v${clean}) is outside curated LTS baseline (18/20/22/24); CVE status not verified.`
  };
}

const UI_DEPS_SET = new Set([
  'react', 'react-dom', 'next', 'astro', 'vue', 'svelte', 'expo', 'react-native',
  'vite', 'tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss', 'nativewind',
  '@angular/core', 'solid-js', 'preact', '@tauri-apps/api'
]);
const UI_DIR_HINTS = ['apps/web', 'apps/landing', 'apps/mobile', 'apps/extension', 'apps/desktop', 'src/components', 'src/pages', 'src/app', 'components', 'pages', 'app'];
const UI_EXT_RE = /\.(?:css|scss|sass|less|tsx|jsx|vue|svelte|astro|html)$/i;

/** @param {string} dir @returns {boolean} */
function hasUiDepsInDir(dir) {
  const pkg = readJsonObject(path.join(dir, 'package.json'));
  if (!pkg) return false;
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  return Object.keys(deps).some(d => UI_DEPS_SET.has(d));
}

/**
 * Determines whether a project has a UI/UX surface.
 * @param {string} [rootDir]
 * @returns {boolean}
 */
export function hasUiSurface(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  if (hasUiDepsInDir(root)) return true;
  if (UI_DIR_HINTS.some(rel => fs.existsSync(path.join(root, rel)))) return true;
  for (const parent of ['apps', 'packages']) {
    const pDir = path.join(root, parent);
    if (!fs.existsSync(pDir) || !fs.statSync(pDir).isDirectory()) continue;
    for (const ent of fs.readdirSync(pDir, { withFileTypes: true })) {
      if (ent.isDirectory() && hasUiDepsInDir(path.join(pDir, ent.name))) return true;
    }
  }
  for (const dir of ['src', 'public']) {
    const target = path.join(root, dir);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) continue;
    try {
      if (fs.readdirSync(target, { recursive: true }).some(e => UI_EXT_RE.test(String(e)))) return true;
    } catch { /* fallback: unreadable dir */ }
  }
  return false;
}
