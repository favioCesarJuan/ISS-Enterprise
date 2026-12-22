#!/usr/bin/env node
/**
 * CSS Cross-Browser Support Checker (Can I Use + WebStatus Baseline)
 * Zero-dependency ESM CLI for the `css-crossbrowser-caniuse` skill.
 *
 * Usage:
 *   node check-css-support.mjs <feature...> [--threshold 95] [--json] [--offline] [--refresh]
 *   node check-css-support.mjs --file <path.css> [--threshold 95] [--json] [--offline]
 *   node check-css-support.mjs --test
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const CORE_BROWSERS = ['chrome', 'edge', 'safari', 'ios_saf', 'firefox'];
const BROWSER_LABELS = {
  chrome: 'Chrome',
  edge: 'Edge',
  safari: 'Safari',
  ios_saf: 'iOS Safari',
  firefox: 'Firefox',
  and_chr: 'Chrome Android'
};

const CANIUSE_DATA_URL = 'https://raw.githubusercontent.com/Fyrd/caniuse/main/data.json';
const WEBSTATUS_API_BASE = 'https://api.webstatus.dev/v1/features';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Curated catalog mapping common CSS properties/features to Can I Use IDs,
 * WebStatus Baseline IDs, CSS file detection patterns, and fallback strategies.
 */
export const FEATURE_CATALOG = [
  {
    key: 'subgrid',
    caniuseId: 'css-subgrid',
    webstatusId: 'subgrid',
    aliases: ['subgrid', 'css-subgrid', 'grid-template-columns: subgrid', 'grid-template-rows: subgrid'],
    cssPattern: /\bgrid-template-(?:columns|rows)\s*:\s*[^;]*\bsubgrid\b/i,
    strategy: 'at-supports',
    probe: '@supports (grid-template-rows: subgrid)',
    offline: { global: 92.5, coreOk: true, note: 'Check older Safari/Chrome if targeting < 2023.' }
  },
  {
    key: 'has',
    caniuseId: 'css-has',
    webstatusId: 'has',
    aliases: ['has', ':has', ':has()', 'css-has', 'parent-selector'],
    cssPattern: /:has\s*\(/i,
    strategy: 'at-supports-selector',
    probe: '@supports selector(:has(*))',
    offline: { global: 93.0, coreOk: true, note: 'Use @supports selector(:has(*)) when targeting Firefox < 121.' }
  },
  {
    key: 'container-queries',
    caniuseId: 'css-container-queries',
    webstatusId: 'container-queries',
    aliases: ['container-queries', '@container', 'container-type', 'css-container-queries'],
    cssPattern: /(?:@container\b|\bcontainer-type\s*:)/i,
    strategy: 'at-supports',
    probe: '@supports (container-type: inline-size)',
    offline: { global: 93.5, coreOk: true, note: 'Probe container-type: inline-size; never @supports at-rule.' }
  },
  {
    key: 'nesting',
    caniuseId: 'css-nesting',
    webstatusId: 'nesting',
    aliases: ['nesting', 'css-nesting'],
    cssPattern: /(?:^|\s)&\s*[:.[#a-z]/im,
    strategy: 'at-supports-selector',
    probe: '@supports selector(&)',
    offline: { global: 91.5, coreOk: true, note: 'LightningCSS/PostCSS can compile nesting automatically.' }
  },
  {
    key: 'cascade-layers',
    caniuseId: 'css-cascade-layers',
    webstatusId: 'cascade-layers',
    aliases: ['layer', '@layer', 'cascade-layers', 'css-cascade-layers'],
    cssPattern: /@layer\b/i,
    strategy: 'at-rule-safe',
    probe: null,
    offline: { global: 95.0, coreOk: true, note: 'Never wrap @layer inside @supports.' }
  },
  {
    key: 'oklch',
    caniuseId: 'css-lch-lab',
    webstatusId: 'oklab',
    aliases: ['oklch', 'oklch()', 'oklab', 'lch', 'lab', 'css-lch-lab'],
    cssPattern: /\b(?:oklch|oklab|lch|lab)\s*\(/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 93.2, coreOk: true, note: 'Place hex/rgb fallback immediately before oklch() declaration.' }
  },
  {
    key: 'color-mix',
    caniuseId: 'mdn-css_types_color_color-mix',
    webstatusId: 'color-mix',
    aliases: ['color-mix', 'color-mix()'],
    cssPattern: /\bcolor-mix\s*\(/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 93.0, coreOk: true, note: 'Use cascade fallback for single color; @supports if contrast couples properties.' }
  },
  {
    key: 'light-dark',
    caniuseId: null,
    webstatusId: 'light-dark',
    aliases: ['light-dark', 'light-dark()'],
    cssPattern: /\blight-dark\s*\(/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 86.0, coreOk: true, note: 'Requires color-scheme: light dark; pair with hex/var fallback.' }
  },
  {
    key: 'backdrop-filter',
    caniuseId: 'css-backdrop-filter',
    webstatusId: 'backdrop-filter',
    aliases: ['backdrop-filter', 'css-backdrop-filter'],
    cssPattern: /\bbackdrop-filter\s*:/i,
    strategy: 'at-supports',
    probe: '@supports ((-webkit-backdrop-filter: blur(8px)) or (backdrop-filter: blur(8px)))',
    offline: { global: 96.0, coreOk: true, note: 'Safari historically needed -webkit-backdrop-filter; keep opaque fallback background.' }
  },
  {
    key: 'text-wrap-balance',
    caniuseId: 'css-text-wrap-balance',
    webstatusId: 'text-wrap-balance',
    aliases: ['text-wrap', 'text-wrap: balance', 'text-wrap-balance', 'css-text-wrap-balance'],
    cssPattern: /\btext-wrap\s*:\s*(?:balance|pretty)\b/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 89.0, coreOk: true, note: 'Degrades harmlessly via CSS cascade; no @supports needed.' }
  },
  {
    key: 'anchor-positioning',
    caniuseId: 'css-anchor-positioning',
    webstatusId: 'anchor-positioning',
    aliases: ['anchor', 'anchor-name', 'position-anchor', 'anchor-positioning', 'css-anchor-positioning'],
    cssPattern: /\b(?:anchor-name|position-anchor|position-area)\s*:/i,
    strategy: 'at-supports',
    probe: '@supports (anchor-name: --a)',
    offline: { global: 70.0, coreOk: false, note: 'Not yet supported across all core browsers; requires absolute positioning fallback.' }
  },
  {
    key: 'scroll-driven-animations',
    caniuseId: null,
    webstatusId: 'scroll-driven-animations',
    aliases: ['scroll-timeline', 'animation-timeline', 'view-timeline', 'scroll-driven-animations'],
    cssPattern: /\b(?:animation-timeline|scroll-timeline|view-timeline)\s*:/i,
    strategy: 'at-supports',
    probe: '@supports (animation-timeline: scroll())',
    offline: { global: 72.0, coreOk: false, note: 'Gate with @supports (animation-timeline: scroll()) and prefers-reduced-motion.' }
  },
  {
    key: 'starting-style',
    caniuseId: null,
    webstatusId: 'starting-style',
    aliases: ['starting-style', '@starting-style'],
    cssPattern: /@starting-style\b/i,
    strategy: 'at-rule-safe',
    probe: null,
    offline: { global: 84.0, coreOk: true, note: 'Safe progressive enhancement; keep visible end state outside @starting-style.' }
  },
  {
    key: 'field-sizing',
    caniuseId: null,
    webstatusId: 'field-sizing',
    aliases: ['field-sizing', 'field-sizing: content'],
    cssPattern: /\bfield-sizing\s*:/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 70.0, coreOk: false, note: 'Limited browser support; keep explicit min-height/rows fallback.' }
  },
  {
    key: 'interpolate-size',
    caniuseId: null,
    webstatusId: 'interpolate-size',
    aliases: ['interpolate-size', 'calc-size'],
    cssPattern: /\b(?:interpolate-size\s*:|calc-size\s*\()/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 68.0, coreOk: false, note: 'Limited support; gracefully falls back to instant height transition.' }
  },
  {
    key: 'scope',
    caniuseId: 'css-cascade-scope',
    webstatusId: 'scope',
    aliases: ['scope', '@scope', 'css-cascade-scope'],
    cssPattern: /@scope\b/i,
    strategy: 'at-rule-safe',
    probe: null,
    offline: { global: 80.0, coreOk: false, note: 'Prefer CSS Modules for strict encapsulation until full cross-browser support.' }
  },
  {
    key: 'property',
    caniuseId: 'mdn-css_at-rules_property',
    webstatusId: 'registered-custom-properties',
    aliases: ['@property', 'css-property', 'registered-custom-properties'],
    cssPattern: /@property\s+--/i,
    strategy: 'at-rule-safe',
    probe: null,
    offline: { global: 93.0, coreOk: true, note: 'Define fallback custom property value on :root or element.' }
  },
  {
    key: 'view-transitions',
    caniuseId: 'view-transitions',
    webstatusId: 'view-transitions',
    aliases: ['view-transition', 'view-transitions', '@view-transition', 'view-transition-name'],
    cssPattern: /(?:@view-transition\b|\bview-transition-name\s*:)/i,
    strategy: 'at-rule-safe',
    probe: null,
    offline: { global: 82.0, coreOk: false, note: 'Progressive enhancement by design; pages still work without transitions.' }
  },
  {
    key: 'viewport-units',
    caniuseId: 'viewport-unit-variants',
    webstatusId: 'viewport-unit-variants',
    aliases: ['dvh', 'svh', 'lvh', 'dvw', 'svw', 'viewport-unit-variants'],
    cssPattern: /\b\d+(?:\.\d+)?(?:dvh|svh|lvh|dvw|svw)\b/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 94.5, coreOk: true, note: 'Write 100vh fallback right before 100svh/100dvh.' }
  },
  {
    key: 'aspect-ratio',
    caniuseId: 'mdn-css_properties_aspect-ratio',
    webstatusId: 'aspect-ratio',
    aliases: ['aspect-ratio'],
    cssPattern: /\baspect-ratio\s*:/i,
    strategy: 'at-supports',
    probe: '@supports (aspect-ratio: 16 / 9)',
    offline: { global: 96.5, coreOk: true, note: 'Widely supported across all modern engines.' }
  },
  {
    key: 'focus-visible',
    caniuseId: 'css-focus-visible',
    webstatusId: 'focus-visible',
    aliases: ['focus-visible', ':focus-visible', 'css-focus-visible'],
    cssPattern: /:focus-visible\b/i,
    strategy: 'at-supports-selector',
    probe: '@supports selector(:focus-visible)',
    offline: { global: 96.0, coreOk: true, note: 'Widely supported across modern browsers.' }
  },
  {
    key: 'overscroll-behavior',
    caniuseId: 'css-overscroll-behavior',
    webstatusId: 'overscroll-behavior',
    aliases: ['overscroll-behavior', 'css-overscroll-behavior'],
    cssPattern: /\boverscroll-behavior\s*:/i,
    strategy: 'cascade',
    probe: null,
    offline: { global: 95.5, coreOk: true, note: 'Safe via cascade; older Safari simply ignores it.' }
  }
];

function getCacheDir() {
  return process.env.CSS_SUPPORT_CACHE_DIR || path.join(os.homedir(), '.cache', 'css-crossbrowser-caniuse');
}

function readJsonCache(filePath, ignoreTtl = false) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!ignoreTtl && Date.now() - stat.mtimeMs > CACHE_TTL_MS) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch { /* fallback: unreadable or stale cache */
    return null;
  }
}

function writeJsonCache(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data));
  } catch { /* fallback: read-only cache dir in sandbox */ }
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'css-crossbrowser-caniuse/1.0' } });
    if (!res.ok) return null;
    return await res.json();
  } catch { /* fallback: network unavailable or timeout */
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildCompactIndex(caniusePayload) {
  const features = {};
  const data = caniusePayload?.data || {};
  const agents = caniusePayload?.agents || {};
  for (const entry of FEATURE_CATALOG) {
    if (!entry.caniuseId || !data[entry.caniuseId]) continue;
    const feat = data[entry.caniuseId];
    const { browsers, missingOrPartial } = parseCanIUseBrowserStats(feat, agents);
    features[entry.key] = {
      featureId: entry.caniuseId,
      title: feat.title || entry.key,
      globalSupport: Number(Number(feat.usage_perc_y || 0).toFixed(2)),
      globalWithPartial: Number((Number(feat.usage_perc_y || 0) + Number(feat.usage_perc_a || 0)).toFixed(2)),
      missingOrPartialCoreBrowsers: missingOrPartial,
      browsers
    };
  }
  return { generatedAt: new Date().toISOString(), source: 'caniuse', features };
}

export async function loadCanIUseData(options = {}) {
  const cachePath = path.join(getCacheDir(), 'caniuse-data.json');
  const indexPath = path.join(getCacheDir(), 'css-index.json');
  if (!options.refresh) {
    const cached = readJsonCache(cachePath, Boolean(options.offline));
    if (cached?.data) {
      if (!readJsonCache(indexPath, false)) writeJsonCache(indexPath, buildCompactIndex(cached));
      return { source: 'caniuse-cache', payload: cached };
    }
  }
  if (options.offline) return { source: 'offline-fallback', payload: null };

  const live = await fetchJsonWithTimeout(CANIUSE_DATA_URL, 10000);
  if (live?.data) {
    writeJsonCache(cachePath, live);
    writeJsonCache(indexPath, buildCompactIndex(live));
    return { source: 'caniuse-live', payload: live };
  }
  const stale = readJsonCache(cachePath, true);
  if (stale?.data) return { source: 'caniuse-stale-cache', payload: stale };
  return { source: 'offline-fallback', payload: null };
}

export async function fetchWebStatusFeature(webstatusId, options = {}) {
  if (!webstatusId) return null;
  const safeId = webstatusId.replace(/[^a-z0-9-_]/gi, '');
  const cachePath = path.join(getCacheDir(), `webstatus-${safeId}.json`);
  if (!options.refresh) {
    const cached = readJsonCache(cachePath, Boolean(options.offline));
    if (cached?.feature_id) return { source: 'webstatus-cache', payload: cached };
  }
  if (options.offline) return null;

  const live = await fetchJsonWithTimeout(`${WEBSTATUS_API_BASE}/${encodeURIComponent(safeId)}`, 6000);
  if (live?.feature_id) {
    writeJsonCache(cachePath, live);
    return { source: 'webstatus-live', payload: live };
  }
  return null;
}

export function resolveCatalogEntry(query) {
  const norm = String(query || '').trim().toLowerCase();
  if (!norm) return null;
  return FEATURE_CATALOG.find(item =>
    item.key === norm ||
    item.caniuseId === norm ||
    item.webstatusId === norm ||
    item.aliases.some(a => a.toLowerCase() === norm)
  ) || null;
}

/**
 * Parses Can I Use browser stats for latest release of each core browser.
 */
export function parseCanIUseBrowserStats(featureObj, agentsMeta) {
  const browsers = {};
  const missingOrPartial = [];

  for (const b of [...CORE_BROWSERS, 'and_chr']) {
    const versions = featureObj.stats?.[b];
    if (!versions) continue;
    const agent = agentsMeta?.[b];
    const verArr = Array.isArray(agent?.versions) ? agent.versions : [];
    const released = verArr.filter(v => v && v !== 'TP' && versions[v] && (agent?.usage_global?.[v] || 0) > 0);
    const nonTp = verArr.filter(v => v && v !== 'TP' && versions[v]);
    let latestVer = released[released.length - 1] || nonTp[nonTp.length - 1] || null;
    if (!latestVer) {
      const keys = Object.keys(versions)
        .filter(k => k !== 'TP')
        .sort((a, c) => (parseFloat(a) || 0) - (parseFloat(c) || 0));
      latestVer = keys[keys.length - 1];
    }
    const raw = String(versions[latestVer] || 'u');
    const code = raw.split(/\s+/)[0];
    const hasPrefix = /\bx\b/.test(raw);
    browsers[b] = { label: BROWSER_LABELS[b] || b, version: latestVer, status: code, hasPrefix, raw };
    if (CORE_BROWSERS.includes(b) && (code !== 'y' || hasPrefix)) {
      missingOrPartial.push({ browser: BROWSER_LABELS[b] || b, id: b, version: latestVer, status: code, hasPrefix });
    }
  }
  return { browsers, missingOrPartial };
}

function selectVerdict(meetsPolicy, strategy) {
  if (meetsPolicy) return 'SAFE_DIRECT';
  if (strategy === 'cascade') return 'FALLBACK_CASCADE';
  if (strategy === 'at-supports-selector') return 'FALLBACK_AT_SUPPORTS_SELECTOR';
  if (strategy === 'at-rule-safe') return 'FALLBACK_AT_RULE_SAFE';
  return 'FALLBACK_AT_SUPPORTS';
}

export async function evaluateFeature(query, caniuseBundle, options = {}) {
  const threshold = Number(options.threshold ?? 95);
  const catalog = resolveCatalogEntry(query);
  const data = caniuseBundle?.payload?.data || null;
  const agents = caniuseBundle?.payload?.agents || null;

  let featureId = catalog?.caniuseId || null;
  if (!featureId && data) {
    const norm = String(query).trim().toLowerCase();
    if (data[norm]) {
      featureId = norm;
    } else {
      const match = Object.entries(data).find(([k, v]) =>
        k.toLowerCase().includes(norm) || String(v.title || '').toLowerCase().includes(norm)
      );
      if (match) featureId = match[0];
    }
  }

  if (featureId && data?.[featureId]) {
    const feat = data[featureId];
    const globalFull = Number(feat.usage_perc_y || 0);
    const globalPartial = Number(feat.usage_perc_a || 0);
    const { browsers, missingOrPartial } = parseCanIUseBrowserStats(feat, agents);
    const meetsPolicy = globalFull >= threshold && missingOrPartial.length === 0;
    const strategy = catalog?.strategy || 'at-supports';
    return {
      query,
      featureId,
      title: feat.title || featureId,
      source: caniuseBundle.source,
      url: `https://caniuse.com/${featureId}`,
      globalSupport: Number(globalFull.toFixed(2)),
      globalWithPartial: Number((globalFull + globalPartial).toFixed(2)),
      threshold,
      meetsPolicy,
      verdict: selectVerdict(meetsPolicy, strategy),
      recommendedProbe: catalog?.probe || null,
      missingOrPartialCoreBrowsers: missingOrPartial,
      browsers,
      notes: catalog?.offline?.note || feat.notes || ''
    };
  }

  const ws = await fetchWebStatusFeature(catalog?.webstatusId || query, options);
  if (ws?.payload) {
    const baselineStatus = ws.payload.baseline?.status || 'limited';
    const impl = ws.payload.browser_implementations || {};
    const missingOrPartial = [];
    for (const [wsKey, label] of [['chrome', 'Chrome'], ['edge', 'Edge'], ['safari', 'Safari'], ['firefox', 'Firefox']]) {
      if (impl[wsKey]?.status !== 'available') {
        missingOrPartial.push({ browser: label, id: wsKey, version: impl[wsKey]?.version || 'n/a', status: 'n', hasPrefix: false });
      }
    }
    const meetsPolicy = baselineStatus === 'widely' && missingOrPartial.length === 0;
    const strategy = catalog?.strategy || 'at-supports';
    return {
      query,
      featureId: ws.payload.feature_id,
      title: ws.payload.name || ws.payload.feature_id,
      source: ws.source,
      url: `https://webstatus.dev/features/${ws.payload.feature_id}`,
      baseline: baselineStatus,
      globalSupport: null,
      threshold,
      meetsPolicy,
      verdict: selectVerdict(meetsPolicy, strategy),
      recommendedProbe: catalog?.probe || null,
      missingOrPartialCoreBrowsers: missingOrPartial,
      notes: catalog?.offline?.note || `WebStatus Baseline: ${baselineStatus}`
    };
  }

  if (catalog) {
    const meetsPolicy = catalog.offline.global >= threshold && catalog.offline.coreOk;
    return {
      query,
      featureId: catalog.caniuseId || catalog.webstatusId || catalog.key,
      title: catalog.key,
      source: 'offline-fallback',
      url: catalog.caniuseId ? `https://caniuse.com/${catalog.caniuseId}` : `https://webstatus.dev/features/${catalog.webstatusId}`,
      globalSupport: catalog.offline.global,
      threshold,
      meetsPolicy,
      verdict: selectVerdict(meetsPolicy, catalog.strategy),
      recommendedProbe: catalog.probe,
      missingOrPartialCoreBrowsers: catalog.offline.coreOk ? [] : [{ browser: 'One or more core browsers', id: 'core', status: 'n' }],
      notes: `${catalog.offline.note} (Offline estimate; re-run with network for live percentages.)`
    };
  }

  return {
    query,
    featureId: null,
    title: query,
    source: caniuseBundle?.source || 'not-found',
    meetsPolicy: false,
    verdict: 'NOT_FOUND',
    notes: 'Feature not found in Can I Use or WebStatus. Try the Can I Use slug (e.g. css-subgrid, css-has).'
  };
}

export function detectProjectBrowserslist(rootDir = process.cwd()) {
  const rcPath = path.join(rootDir, '.browserslistrc');
  if (fs.existsSync(rcPath)) {
    return { source: '.browserslistrc', value: fs.readFileSync(rcPath, 'utf-8').trim() };
  }
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg.browserslist) return { source: 'package.json', value: pkg.browserslist };
    } catch { /* fallback: unreadable package.json */ }
  }
  return null;
}

export async function auditCssFile(filePath, caniuseBundle, options = {}) {
  const resolved = path.resolve(filePath);
  const raw = fs.readFileSync(resolved, 'utf-8');
  const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  const supportsNotMatches = stripped.match(/@supports\s+not\b/gi) || [];
  const findings = [];

  for (const entry of FEATURE_CATALOG) {
    if (!entry.cssPattern.test(stripped)) continue;
    const evaluation = await evaluateFeature(entry.key, caniuseBundle, options);
    const hasAtSupportsGuard = entry.probe
      ? stripped.toLowerCase().includes('@supports')
      : false;
    findings.push({
      ...evaluation,
      hasAtSupportsInFile: hasAtSupportsGuard
    });
  }

  return {
    file: resolved,
    browserslist: detectProjectBrowserslist(path.dirname(resolved)),
    antipatterns: supportsNotMatches.length > 0
      ? [{ code: 'SUPPORTS_NOT_ANTIPATTERN', count: supportsNotMatches.length, message: 'Avoid `@supports not (...)` for fallbacks; write base fallback first and enhance inside `@supports (...)`.' }]
      : [],
    findings
  };
}

function runSelfTest() {
  const mockData = {
    source: 'mock-caniuse',
    payload: {
      agents: {
        chrome: { versions: ['129', '130'], usage_global: { '130': 25 } },
        edge: { versions: ['129', '130'], usage_global: { '130': 5 } },
        safari: { versions: ['17.6', '18'], usage_global: { '18': 4 } },
        ios_saf: { versions: ['17.6', '18'], usage_global: { '18': 12 } },
        firefox: { versions: ['3.6', '132', '133'], usage_global: { '132': 2.5 } }
      },
      data: {
        'css-subgrid': {
          title: 'CSS Subgrid',
          usage_perc_y: 92.4,
          usage_perc_a: 0.2,
          stats: { chrome: { '130': 'y' }, edge: { '130': 'y' }, safari: { '18': 'y' }, ios_saf: { '18': 'y' }, firefox: { '3.6': 'n', '132': 'y', '133': 'y' } }
        },
        'css-anchor-positioning': {
          title: 'CSS Anchor Positioning',
          usage_perc_y: 71.0,
          usage_perc_a: 0,
          stats: { chrome: { '130': 'y' }, edge: { '130': 'y' }, safari: { '18': 'n' }, ios_saf: { '18': 'n' }, firefox: { '132': 'n' } }
        },
        'mdn-css_properties_aspect-ratio': {
          title: 'CSS aspect-ratio',
          usage_perc_y: 96.8,
          usage_perc_a: 0,
          stats: { chrome: { '130': 'y' }, edge: { '130': 'y' }, safari: { '18': 'y' }, ios_saf: { '18': 'y' }, firefox: { '132': 'y' } }
        }
      }
    }
  };

  return Promise.all([
    evaluateFeature('subgrid', mockData, { threshold: 95, offline: true }),
    evaluateFeature('anchor-positioning', mockData, { threshold: 95, offline: true }),
    evaluateFeature('aspect-ratio', mockData, { threshold: 95, offline: true })
  ]).then(([subgrid, anchor, aspect]) => {
    if (subgrid.verdict !== 'FALLBACK_AT_SUPPORTS') throw new Error(`Expected FALLBACK_AT_SUPPORTS for subgrid, got ${subgrid.verdict}`);
    if (anchor.verdict !== 'FALLBACK_AT_SUPPORTS' || anchor.missingOrPartialCoreBrowsers.length !== 3) {
      throw new Error('Expected 3 missing core browsers for anchor-positioning');
    }
    if (aspect.verdict !== 'SAFE_DIRECT') throw new Error(`Expected SAFE_DIRECT for aspect-ratio, got ${aspect.verdict}`);
    const tmpCss = path.join(os.tmpdir(), `css-guard-test-${Date.now()}.css`);
    try {
      fs.writeFileSync(tmpCss, '.a { grid-template-rows: subgrid; }\n@supports not (display: grid) { .a { display: block; } }\n');
      return auditCssFile(tmpCss, mockData, { threshold: 95, offline: true }).then(audit => {
        if (audit.antipatterns.length !== 1) throw new Error('Expected SUPPORTS_NOT_ANTIPATTERN');
        if (audit.findings.length !== 1 || audit.findings[0].featureId !== 'css-subgrid') throw new Error('Expected css-subgrid finding');
        console.log('[CSS-SUPPORT]: All self-tests PASSED.');
      });
    } finally {
      if (fs.existsSync(tmpCss)) fs.unlinkSync(tmpCss);
    }
  });
}

function formatResultLine(r) {
  const cov = r.globalSupport !== null && r.globalSupport !== undefined
    ? `${r.globalSupport}% global`
    : (r.baseline ? `Baseline: ${r.baseline}` : 'N/A');
  const missing = r.missingOrPartialCoreBrowsers?.length
    ? ` | Core gaps: ${r.missingOrPartialCoreBrowsers.map(m => `${m.browser} (${m.status}${m.hasPrefix ? ' prefix' : ''})`).join(', ')}`
    : ' | Core 5: OK';
  const probe = r.recommendedProbe ? `\n    Probe: ${r.recommendedProbe}` : '';
  return `- ${r.title} [${r.verdict}] (${cov}${missing}) [${r.source}]${probe}\n    ${r.notes}`;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--test')) {
    await runSelfTest();
    return;
  }

  const isJson = args.includes('--json');
  const offline = args.includes('--offline');
  const refresh = args.includes('--refresh');
  const thresholdIdx = args.indexOf('--threshold');
  const threshold = thresholdIdx >= 0 && args[thresholdIdx + 1] ? Number(args[thresholdIdx + 1]) : 95;
  const fileIdx = args.indexOf('--file');
  const fileTarget = fileIdx >= 0 ? args[fileIdx + 1] : null;

  const skipIdx = new Set();
  if (thresholdIdx >= 0) { skipIdx.add(thresholdIdx); skipIdx.add(thresholdIdx + 1); }
  if (fileIdx >= 0) { skipIdx.add(fileIdx); skipIdx.add(fileIdx + 1); }
  const queries = args.filter((a, i) => !a.startsWith('-') && !skipIdx.has(i));

  if (!fileTarget && queries.length === 0) {
    console.error('Usage: node check-css-support.mjs <feature...> | --file <path.css> [--threshold 95] [--json] [--offline] [--refresh] [--test]');
    process.exitCode = 1;
    return;
  }

  const caniuseBundle = await loadCanIUseData({ offline, refresh });
  if (fileTarget) {
    const report = await auditCssFile(fileTarget, caniuseBundle, { threshold, offline, refresh });
    if (isJson) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(`CSS Audit: ${report.file} (threshold >= ${threshold}%)`);
      if (report.browserslist) console.log(`Project browserslist (${report.browserslist.source}): ${JSON.stringify(report.browserslist.value)}`);
      for (const ap of report.antipatterns) console.log(`[WARN] ${ap.code}: ${ap.message}`);
      if (report.findings.length === 0) console.log('No tracked modern CSS features requiring special review detected.');
      for (const f of report.findings) console.log(formatResultLine(f));
    }
    return;
  }

  const results = [];
  for (const q of queries) {
    results.push(await evaluateFeature(q, caniuseBundle, { threshold, offline, refresh }));
  }
  if (isJson) console.log(JSON.stringify({ threshold, browserslist: detectProjectBrowserslist(), results }, null, 2));
  else {
    console.log(`CSS Support Check (threshold >= ${threshold}% + 5 core browsers):`);
    for (const r of results) console.log(formatResultLine(r));
  }
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
if (isDirectRun) {
  main().catch(err => {
    console.error(`[CSS-SUPPORT ERROR]: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
