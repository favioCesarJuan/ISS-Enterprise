#!/usr/bin/env node
/**
 * ==============================================================================
 * POST-EDIT POLICY & HYGIENE CHECK (postInvocation Hook)
 * ==============================================================================
 * Static deterministic checks on generated or modified files:
 * 1. Prohibition of continuous HTTP polling via setInterval
 * 2. Adaptive styling policy enforcement (Tailwind/NativeWind vs CSS Modules)
 * 3. Debug console.log hygiene warnings
 * 4. KISS complexity & error-handling heuristics (warnings only, 0 dependencies)
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { getHookLabel } from './theme-loader.js';
import { isDirectExecution, loadEffectivePolicy, isRuleActive } from './policy-loader.js';

const policyLabel = () => getHookLabel('policy');
const simLabel = () => getHookLabel('sim');

export const POLICY_RULES = [
  {
    id: 'NO_CONTINUOUS_POLLING',
    pack: 'core',
    name: 'Prohibition of Continuous Polling',
    regex: /setInterval\s*\(\s*(async\s*)?\(\s*\)\s*=>.*(fetch|axios|api\b)/s,
    message: 'Continuous HTTP polling with setInterval is forbidden. Use WebSockets, SSE, or event-driven revalidation.',
    severity: 'ERROR'
  },
  {
    id: 'NO_TAILWIND_IMPORT',
    pack: 'core',
    name: 'Strict CSS3 & StyleSheet Governance',
    regex: /(?:^\s*(?:import|export)\s+[^\n]*?\bfrom\s+['"](?:tailwindcss|nativewind)['"]|\brequire\s*\(\s*['"](?:tailwindcss|nativewind)['"]\s*\)|@import\s+['"](?:tailwindcss|nativewind)['"])/m,
    message: 'TailwindCSS/NativeWind are forbidden by project policy. Use CSS Modules (*.module.css) or React Native StyleSheet.create.',
    severity: 'ERROR'
  },
  {
    id: 'NO_RAW_CONSOLE_LOG_PRODUCTION',
    pack: 'core',
    name: 'Clean Code Hygiene',
    regex: /console\.log\s*\(/,
    message: 'Raw console.log left in domain code. Use structured logger or remove before completing.',
    severity: 'WARNING'
  },
  {
    id: 'NO_CLIENT_SECRET_ENV',
    pack: 'security',
    name: 'Client Bundle Secret Isolation',
    regex: /\b(?:VITE|NEXT_PUBLIC|PUBLIC)_[A-Z0-9_]*(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|STRIPE_SECRET|RESEND_API_KEY|SMTP_PASS)[A-Z0-9_]*\b/i,
    message: 'Secret-class credential exposed in client-prefixed env var (VITE_/NEXT_PUBLIC_/PUBLIC_). Keep payment, AI, SMTP, and service_role keys server-side only.',
    severity: 'ERROR'
  },
  {
    id: 'NO_PROD_SOURCEMAPS',
    pack: 'security',
    name: 'Disable Production Client Source Maps',
    regex: /\b(?:productionBrowserSourceMaps|sourcemap)\s*:\s*true\b/,
    message: 'Production client source maps appear enabled in bundler config. Set sourcemap/productionBrowserSourceMaps to false before shipping.',
    severity: 'WARNING'
  }
];

export const HEALTH_RULES = POLICY_RULES;

export const KISS_DEFAULTS = {
  maxFileLines: 400,
  maxControlNesting: 4,
  maxParams: 5,
  maxFunctionLines: 80
};

export const KISS_RULES = [
  {
    id: 'KISS_EXCESSIVE_FILE_LENGTH',
    name: 'KISS Module Size Limit',
    message: 'Module exceeds recommended line limit. Split responsibilities into smaller cohesive modules.',
    severity: 'WARNING'
  },
  {
    id: 'KISS_DEEP_NESTING',
    name: 'KISS Shallow Control Flow',
    message: 'Deep control-flow nesting detected. Prefer early returns or extract small helper functions.',
    severity: 'WARNING'
  },
  {
    id: 'KISS_EXCESSIVE_PARAMS',
    name: 'KISS Narrow Function Signature',
    message: 'Function accepts too many positional parameters. Prefer an options object or split responsibilities.',
    severity: 'WARNING'
  },
  {
    id: 'KISS_LONG_FUNCTION',
    name: 'KISS Single-Purpose Function Length',
    message: 'Function exceeds recommended length. Break long routines into focused, testable helpers.',
    severity: 'WARNING'
  },
  {
    id: 'KISS_SWALLOWED_ERROR',
    name: 'KISS Explicit Failure Handling',
    message: 'Empty catch block swallows errors silently. Handle the failure explicitly or document intent.',
    severity: 'WARNING'
  }
];

const CODE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.go', '.rs', '.java', '.cs', '.kt', '.rb', '.php'
]);

const CLIENT_CODE_EXTENSIONS = new Set([...CODE_EXTENSIONS, '.astro', '.vue', '.svelte']);
const BUNDLER_CONFIG_REGEX = /(?:^|\/)(?:vite|next)\.config\.[cm]?[jt]s$/i;
const ENV_FILE_REGEX = /^\.env(?:\.|$)/i;

const CLI_CONSOLE_EXEMPT_REGEX = /(?:^|\/)(?:bin|examples|scripts|\.agents\/hooks)\/|(?:^|\/)(?:cli|cli-handlers|themes|auditor|updater|cold-reviewer|advisor)\.js$/i;
const TEST_FILE_EXEMPT_REGEX = /(?:^|\/)(?:test|tests|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i;

const CONTROL_KEYWORDS = new Set(['if', 'else', 'for', 'while', 'switch', 'catch', 'with', 'return', 'typeof', 'delete']);

/**
 * Replaces comments and string/template literals with spaces while preserving
 * newline positions so line counts and brace depth remain accurate.
 * @param {string} code
 * @returns {string}
 */
function stripCommentsAndStrings(code = '') {
  const len = code.length;
  const out = [];
  let i = 0;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        out.push(code[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (i < len) {
        out.push(' ', ' ');
        i += 2;
      }
      continue;
    }

    // Line comment // ...
    if (ch === '/' && next === '/') {
      while (i < len && code[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }

    // String or template literal: '...', "...", `...`
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out.push(' ');
      i++;
      while (i < len) {
        const cur = code[i];
        if (cur === '\\') {
          out.push(' ');
          i++;
          if (i < len) {
            out.push(code[i] === '\n' ? '\n' : ' ');
            i++;
          }
          continue;
        }
        if (cur === quote) {
          out.push(' ');
          i++;
          break;
        }
        out.push(cur === '\n' ? '\n' : ' ');
        i++;
      }
      continue;
    }

    out.push(ch);
    i++;
  }

  return out.join('');
}

/**
 * @typedef {{ ruleId: string, ruleName: string, message: string, severity: string, file: string }} PolicyIssue
 * @typedef {{
 *   maxFileLines?: number,
 *   maxControlNesting?: number,
 *   maxParams?: number,
 *   maxFunctionLines?: number
 * }} KissOptions
 * @typedef {KissOptions & {
 *   allowTailwind?: boolean,
 *   rigidity?: string,
 *   strictConsoleLog?: boolean,
 *   enableKiss?: boolean,
 *   rootDir?: string,
 *   rulePacks?: string[],
 *   disabledRules?: string[]
 * }} PolicyCheckOptions
 */

/**
 * Extracts content inside balanced parentheses starting at openIdx.
 * @param {string} text
 * @param {number} openIdx
 * @returns {string}
 */
function extractBalancedParens(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      depth--;
      if (depth === 0) {
        return text.slice(openIdx + 1, i);
      }
    }
  }
  return '';
}

/**
 * Counts top-level comma-separated parameters, ignoring commas inside <>, (), [], {}.
 */
function countTopLevelParams(paramText = '') {
  const trimmed = paramText.trim();
  if (!trimmed) return 0;

  let count = 1;
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let angle = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const prev = trimmed[i - 1];
    const next = trimmed[i + 1];

    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(0, brace - 1);
    else if (ch === '<' && next !== '=' && prev !== '=') angle++;
    else if (ch === '>' && prev !== '=' && angle > 0) angle--;
    else if (ch === ',' && paren === 0 && bracket === 0 && brace === 0 && angle === 0) {
      count++;
    }
  }

  return count;
}

/**
 * Runs deterministic KISS simplicity & complexity heuristics on code content.
 * @param {string} filePath
 * @param {string} [content]
 * @param {KissOptions & { rigidity?: string, policy?: any }} [options]
 * @returns {PolicyIssue[]}
 */
export function evaluateKissHeuristics(filePath, content = '', options = {}) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext && !CODE_EXTENSIONS.has(ext)) {
    return [];
  }

  const policy = options.policy || loadEffectivePolicy(process.cwd(), { rigidity: options.rigidity });
  const maxFileLines = options.maxFileLines ?? KISS_DEFAULTS.maxFileLines;
  const maxControlNesting = options.maxControlNesting ?? KISS_DEFAULTS.maxControlNesting;
  const maxParams = options.maxParams ?? KISS_DEFAULTS.maxParams;
  const maxFunctionLines = options.maxFunctionLines ?? KISS_DEFAULTS.maxFunctionLines;

  /** @type {PolicyIssue[]} */
  const issues = [];
  /** @param {string} ruleId @param {string} [detail] */
  const pushIssue = (ruleId, detail) => {
    if (!isRuleActive(ruleId, policy, 'kiss')) return;
    const rule = KISS_RULES.find(r => r.id === ruleId);
    if (!rule) return;
    issues.push({
      ruleId: rule.id,
      ruleName: rule.name,
      message: detail ? `${rule.message} (${detail})` : rule.message,
      severity: rule.severity,
      file: filePath
    });
  };

  // 1. Module length (non-empty lines)
  const rawLines = content.split(/\r?\n/);
  const nonEmptyLines = rawLines.filter(l => l.trim().length > 0).length;
  if (nonEmptyLines > maxFileLines) {
    pushIssue('KISS_EXCESSIVE_FILE_LENGTH', `${nonEmptyLines} > ${maxFileLines} non-empty lines`);
  }

  // 2. Undocumented empty catch blocks (inspected on raw content so catch { /* reason */ } is allowed)
  if (/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(content)) {
    pushIssue('KISS_SWALLOWED_ERROR', 'empty catch block');
  }

  // Strip comments and literals for structural parameter, nesting, and length checks
  const stripped = stripCommentsAndStrings(content);

  // 3. Excessive positional parameters
  let maxObservedParams = 0;
  const sigRegex = /(?:^|[^\w$.])(?:function\b\s*[A-Za-z0-9_$]*|def\s+[A-Za-z0-9_]+|(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*(?:async\s*)?|(?:(?:public|private|protected|static|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*))\s*\(/g;
  let sigMatch;
  while ((sigMatch = sigRegex.exec(stripped)) !== null) {
    const methodName = sigMatch[1];
    if (methodName && CONTROL_KEYWORDS.has(methodName)) {
      continue;
    }
    const openParenIdx = stripped.indexOf('(', sigMatch.index + sigMatch[0].length - 1);
    if (openParenIdx === -1) continue;
    const paramText = extractBalancedParens(stripped, openParenIdx);
    const paramCount = countTopLevelParams(paramText);
    if (paramCount > maxObservedParams) {
      maxObservedParams = paramCount;
    }
  }
  if (maxObservedParams > maxParams) {
    pushIssue('KISS_EXCESSIVE_PARAMS', `${maxObservedParams} > ${maxParams} params`);
  }

  // 4 & 5. Deep control-flow nesting and overly long functions
  const strippedLines = stripped.split(/\r?\n/);
  let braceDepth = 0;
  /** @type {number[]} */
  const controlStack = [];
  /** @type {Array<{ startLine: number, openDepth: number }>} */
  const fnStack = [];
  let maxObservedNesting = 0;
  let maxObservedFnLines = 0;

  for (let idx = 0; idx < strippedLines.length; idx++) {
    const line = strippedLines[idx];
    let pendingControl = /(?:^|[^\w$.])(?:if|for|while|switch|try|catch)\b/.test(line);
    const hasFnSyntax =
      /(?:^|[^\w$.])(?:function\b|=>\s*\{)/.test(line) ||
      /^\s*(?:(?:export|public|private|protected|static|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^;]*\)\s*(?::[^{;]+)?\{/.test(line);
    const startsWithControl = /^\s*(?:else\s+)?(?:if|for|while|switch|try|catch)\b/.test(line);
    let pendingFn = hasFnSyntax && !startsWithControl;

    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '{') {
        braceDepth++;
        if (pendingControl) {
          controlStack.push(braceDepth);
          pendingControl = false;
          if (controlStack.length > maxObservedNesting) {
            maxObservedNesting = controlStack.length;
          }
        }
        if (pendingFn) {
          fnStack.push({ startLine: idx + 1, openDepth: braceDepth });
          pendingFn = false;
        }
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        while (controlStack.length > 0 && controlStack[controlStack.length - 1] > braceDepth) {
          controlStack.pop();
        }
        while (fnStack.length > 0 && fnStack[fnStack.length - 1].openDepth > braceDepth) {
          const fn = fnStack.pop();
          if (!fn) continue;
          const fnLen = (idx + 1) - fn.startLine + 1;
          if (fnLen > maxObservedFnLines) {
            maxObservedFnLines = fnLen;
          }
        }
      }
    }
  }

  if (maxObservedNesting > maxControlNesting) {
    pushIssue('KISS_DEEP_NESTING', `depth ${maxObservedNesting} > ${maxControlNesting}`);
  }
  if (maxObservedFnLines > maxFunctionLines) {
    pushIssue('KISS_LONG_FUNCTION', `${maxObservedFnLines} > ${maxFunctionLines} lines`);
  }

  return issues;
}

/** @param {string} code @returns {string} */
function stripJsCommentsOnly(code) {
  return String(code)
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Resolves the scannable text for a rule, or null if the rule does not apply to filePath.
 * @param {string} ruleId
 * @param {{ normalizedPath: string, content: string, stripped: string, allowTailwind: boolean, isCliEntrypoint: boolean }} ctx
 * @returns {string | null}
 */
function resolvePolicyTarget(ruleId, ctx) {
  if (ruleId === 'NO_TAILWIND_IMPORT') {
    if (ctx.allowTailwind || TEST_FILE_EXEMPT_REGEX.test(ctx.normalizedPath)) return null;
    return stripJsCommentsOnly(ctx.content);
  }
  if (ruleId === 'NO_RAW_CONSOLE_LOG_PRODUCTION') return ctx.isCliEntrypoint ? null : ctx.stripped;
  if (ruleId === 'NO_CLIENT_SECRET_ENV') {
    const isEnv = ENV_FILE_REGEX.test(path.basename(ctx.normalizedPath));
    const ext = path.extname(ctx.normalizedPath).toLowerCase();
    if (!isEnv && !CLIENT_CODE_EXTENSIONS.has(ext)) return null;
    return isEnv ? ctx.content.replace(/^\s*#.*$/gm, '') : ctx.stripped;
  }
  if (ruleId === 'NO_PROD_SOURCEMAPS') {
    return BUNDLER_CONFIG_REGEX.test(ctx.normalizedPath) ? ctx.stripped : null;
  }
  return ctx.stripped;
}

/**
 * Detects Spanish Markdown files whose prose was stripped of orthographic accents (adapted from @keber/qa-framework).
 * @param {string} filePath
 * @param {string} content
 * @returns {PolicyIssue[]}
 */
function checkSpanishMarkdownAccents(filePath, content) {
  if (!filePath.toLowerCase().endsWith('.md')) return [];
  const prose = content
    .replace(/^---\n[\s\S]*?\n---/, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\]\([^)]*\)/g, '] ')
    .replace(/<[^>\n]*>/g, ' ');
  const words = prose.toLowerCase().match(/[a-z\u00e0-\u00ff]+/g) || [];
  if (words.length < 60) return [];
  const markers = new Set(['que', 'para', 'con', 'por', 'los', 'las', 'del', 'una', 'como', 'pero', 'este', 'esta', 'estos', 'estas', 'sin', 'sobre', 'desde', 'cuando', 'donde', 'cada', 'todo', 'todos', 'toda', 'todas', 'entre', 'hasta', 'porque', 'segun', 'debe', 'deben', 'ser', 'son', 'hay', 'muy', 'ya', 'si', 'lo', 'le', 'se']);
  const density = words.filter((w) => markers.has(w)).length / words.length;
  if (density >= 0.07 && !/[\u00e1\u00e9\u00ed\u00f3\u00fa\u00c1\u00c9\u00cd\u00d3\u00da\u00f1\u00d1\u00fc\u00dc]/.test(content)) {
    return [{
      ruleId: 'QA_SPANISH_ACCENTS_STRIPPED',
      ruleName: 'Spanish Orthographic Accent Integrity',
      message: 'Spanish Markdown prose contains >= 60 words with no accented characters; preserve tildes (a/e/i/o/u/n) to prevent UI/spec selector mismatches.',
      severity: 'WARNING',
      file: filePath
    }];
  }
  return [];
}

/**
 * Detects terminal/parser-unsafe typographic smart quotes and UTF-8 BOM in code/env files (adapted from @keber/qa-framework).
 * @param {string} filePath
 * @param {string} content
 * @returns {PolicyIssue[]}
 */
function checkUnsafeTypographicChars(filePath, content) {
  if (!/(?:\.(?:[cm]?[jt]s|tsx|jsx|sh|ps1|example)$|^\.env(?:\.|$))/i.test(path.basename(filePath))) return [];
  if (/[\u201C\u201D\u2018\u2019\uFEFF]/.test(content)) {
    return [{
      ruleId: 'QA_UNSAFE_TYPOGRAPHIC_CHARS',
      ruleName: 'Terminal & Parser Character Safety',
      message: 'Smart quotes or UTF-8 BOM detected in code/config file; replace with ASCII quotes (" or \') to avoid parser/terminal failures.',
      severity: 'WARNING',
      file: filePath
    }];
  }
  return [];
}

/**
 * Detects arbitrary waitForTimeout() sleeps in Playwright/E2E test specs (adapted from @keber/qa-framework).
 * @param {string} filePath
 * @param {string} content
 * @returns {PolicyIssue[]}
 */
function checkE2eArbitrarySleep(filePath, content) {
  if (!/(?:\.(?:spec|e2e)\.[cm]?[jt]sx?$|(?:^|\/)(?:e2e|playwright)\/.*\.[cm]?[jt]sx?$)/i.test(filePath)) return [];
  if (/\bwaitForTimeout\s*\(/.test(stripCommentsAndStrings(content)) || /\.waitForTimeout\s*\(/.test(content)) {
    return [{
      ruleId: 'QA_E2E_ARBITRARY_SLEEP',
      ruleName: 'E2E Deterministic Wait Policy',
      message: 'Arbitrary waitForTimeout() sleep detected in E2E spec; replace with deterministic locator/network assertions.',
      severity: 'WARNING',
      file: filePath
    }];
  }
  return [];
}

/**
 * Scans a file's content against policy rules and KISS simplicity heuristics.
 * @param {string} filePath
 * @param {string} content
 * @param {PolicyCheckOptions} [options]
 * @returns {PolicyIssue[]}
 */
export function checkFilePolicy(filePath, content, options = {}) {
  /** @type {PolicyIssue[]} */
  const issues = [];
  const policy = loadEffectivePolicy(options.rootDir || process.cwd(), {
    allowTailwind: options.allowTailwind,
    rigidity: options.rigidity,
    rulePacks: options.rulePacks,
    disabledRules: options.disabledRules
  });
  const allowTailwind = policy.allowTailwind;
  const rigidity = policy.rigidity;
  const normalizedPath = String(filePath || '').replace(/\\/g, '/');
  const stripped = stripCommentsAndStrings(content);
  const isCliEntrypoint = CLI_CONSOLE_EXEMPT_REGEX.test(normalizedPath) && options.strictConsoleLog !== true;
  const ctx = { normalizedPath, content, stripped, allowTailwind, isCliEntrypoint };

  for (const rule of POLICY_RULES) {
    if (!isRuleActive(rule.id, policy, rule.pack || 'core')) continue;
    const targetText = resolvePolicyTarget(rule.id, ctx);
    if (targetText === null || !rule.regex.test(targetText)) {
      continue;
    }
    issues.push({
      ruleId: rule.id,
      ruleName: rule.name,
      message: rule.message,
      severity: rigidity === 'fast-track' && rule.severity === 'ERROR' ? 'WARNING' : rule.severity,
      file: filePath
    });
  }

  if (options.enableKiss !== false) {
    issues.push(...evaluateKissHeuristics(filePath, content, { ...options, policy }));
  }

  if (isRuleActive('QA_SPANISH_ACCENTS_STRIPPED', policy, 'core')) {
    issues.push(...checkSpanishMarkdownAccents(normalizedPath, content));
  }
  if (isRuleActive('QA_UNSAFE_TYPOGRAPHIC_CHARS', policy, 'core')) {
    issues.push(...checkUnsafeTypographicChars(normalizedPath, content));
  }
  if (isRuleActive('QA_E2E_ARBITRARY_SLEEP', policy, 'core')) {
    issues.push(...checkE2eArbitrarySleep(normalizedPath, content));
  }

  return issues;
}

export const diagnoseFileContent = checkFilePolicy;

function runSelfTest() {
  console.log(`${simLabel()} ${policyLabel()}: Running post-edit policy check self-test...`);

  const dirtyPollingCode = `
    useEffect(() => {
      const interval = setInterval(async () => {
        await api.get('/workdays');
      }, 5000);
      return () => clearInterval(interval);
    }, []);
  `;

  const tailwindCode = `
    import { twMerge } from 'tailwindcss';
    export const Button = () => <div className="p-4 bg-blue-500" />;
  `;

  const kissViolationCode = `
    export function overComplicated(a, b, c, d, e, f) {
      try {
        if (a) {
          for (const x of b) {
            if (c) {
              while (d) {
                if (e) {
                  return f;
                }
              }
            }
          }
        }
      } catch {}
    }
  `;

  const cleanCode = `
    import styles from './Button.module.css';
    export const Button = () => <button className={styles.primary}>Click</button>;
  `;

  const docTemplateCode = `
    export const doc = \`BAN continuous polling: setInterval(() => fetch('/x'), 1000)\`;
  `;

  const clientSecretCode = `const k = import.meta.env.VITE_OPENAI_API_KEY;`;
  const envSecretCode = `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=abc\n`;
  const sourceMapCfg = `export default { build: { sourcemap: true } };`;
  const mdDocCode = `Never expose VITE_OPENAI_API_KEY in browser env.`;
  const normalTsCode = `const cfg = { sourcemap: true };`;

  const pollIssues = checkFilePolicy('poll.ts', dirtyPollingCode);
  const tailwindIssues = checkFilePolicy('tw.tsx', tailwindCode);
  const kissIssues = checkFilePolicy('complex.ts', kissViolationCode);
  const cleanIssues = checkFilePolicy('clean.tsx', cleanCode);
  const docIssues = checkFilePolicy('generator.js', docTemplateCode);
  const secretCodeIssues = checkFilePolicy('src/client.ts', clientSecretCode);
  const secretEnvIssues = checkFilePolicy('.env', envSecretCode);
  const sourceMapIssues = checkFilePolicy('vite.config.ts', sourceMapCfg);
  const mdDocIssues = checkFilePolicy('README.md', mdDocCode);
  const normalTsIssues = checkFilePolicy('src/normal.ts', normalTsCode);
  const strippedSpanishMd =
    'Este documento describe como los usuarios deben configurar cada modulo del sistema para que todos los procesos funcionen sin errores cuando se ejecuta la validacion automatica sobre los formularios y las tablas del panel principal pero la documentacion debe conservar cada tilde porque de lo contrario los selectores fallan en produccion y generan falsos negativos en todas las pruebas automaticas que corren sobre cada ambiente de integracion continua.';
  const validSpanishMd =
    'Este documento describe cómo los usuarios deben configurar cada módulo del sistema para que todos los procesos funcionen sin errores cuando se ejecuta la validación automática sobre los formularios y las tablas del panel principal.';
  const smartQuoteTs = `const msg = ${String.fromCharCode(0x201c)}hola${String.fromCharCode(0x201d)};`;
  const e2eSleepSpec = `test('login', async ({ page }) => { await page.waitForTimeout(500); });`;
  const spanishAccentIssues = checkFilePolicy('docs/spec.md', strippedSpanishMd);
  const spanishValidIssues = checkFilePolicy('docs/spec.md', validSpanishMd);
  const smartQuoteIssues = checkFilePolicy('src/config.ts', smartQuoteTs);
  const e2eSleepIssues = checkFilePolicy('tests/e2e/login.spec.ts', e2eSleepSpec);

  let passed = true;

  if (!pollIssues.some(i => i.ruleId === 'NO_CONTINUOUS_POLLING')) {
    console.error('FAILED: Did not catch continuous polling.');
    passed = false;
  } else {
    console.log('CAUGHT continuous polling violation.');
  }

  if (!tailwindIssues.some(i => i.ruleId === 'NO_TAILWIND_IMPORT')) {
    console.error('FAILED: Did not catch forbidden Tailwind import.');
    passed = false;
  } else {
    console.log('CAUGHT forbidden Tailwind import.');
  }

  const hasClientSecretCode = secretCodeIssues.some(i => i.ruleId === 'NO_CLIENT_SECRET_ENV' && i.severity === 'ERROR');
  const hasClientSecretEnv = secretEnvIssues.some(i => i.ruleId === 'NO_CLIENT_SECRET_ENV' && i.severity === 'ERROR');
  const hasSourceMapWarn = sourceMapIssues.some(i => i.ruleId === 'NO_PROD_SOURCEMAPS' && i.severity === 'WARNING');
  if (!hasClientSecretCode || !hasClientSecretEnv || !hasSourceMapWarn) {
    console.error('FAILED: Did not catch client secret env or prod sourcemap rule.', {
      secretCodeIssues,
      secretEnvIssues,
      sourceMapIssues
    });
    passed = false;
  } else {
    console.log('CAUGHT client secret env and production sourcemap exposure.');
  }

  const hasKissNesting = kissIssues.some(i => i.ruleId === 'KISS_DEEP_NESTING');
  const hasKissParams = kissIssues.some(i => i.ruleId === 'KISS_EXCESSIVE_PARAMS');
  const hasKissCatch = kissIssues.some(i => i.ruleId === 'KISS_SWALLOWED_ERROR');
  if (!hasKissNesting || !hasKissParams || !hasKissCatch) {
    console.error('FAILED: Did not catch KISS complexity/error-handling violations.', kissIssues);
    passed = false;
  } else {
    console.log('CAUGHT KISS heuristics (deep nesting, >5 params, swallowed error).');
  }

  if (
    !spanishAccentIssues.some(i => i.ruleId === 'QA_SPANISH_ACCENTS_STRIPPED') ||
    spanishValidIssues.some(i => i.ruleId === 'QA_SPANISH_ACCENTS_STRIPPED') ||
    !smartQuoteIssues.some(i => i.ruleId === 'QA_UNSAFE_TYPOGRAPHIC_CHARS') ||
    !e2eSleepIssues.some(i => i.ruleId === 'QA_E2E_ARBITRARY_SLEEP')
  ) {
    console.error('FAILED: Did not enforce qa-framework accent/char/E2E rules.', {
      spanishAccentIssues,
      spanishValidIssues,
      smartQuoteIssues,
      e2eSleepIssues
    });
    passed = false;
  } else {
    console.log('CAUGHT qa-framework accent stripping, smart quotes, and E2E waitForTimeout.');
  }

  if (cleanIssues.length > 0 || docIssues.length > 0 || mdDocIssues.length > 0 || normalTsIssues.length > 0) {
    console.error('FAILED: False positives on clean, markdown, or non-config code:', [
      ...cleanIssues,
      ...docIssues,
      ...mdDocIssues,
      ...normalTsIssues
    ]);
    passed = false;
  } else {
    console.log('CLEAN code passed with 0 policy issues.');
  }

  if (passed) {
    console.log(`${policyLabel()}: All policy checks PASSED.`);
    process.exit(0);
  } else {
    console.error(`${policyLabel()}: Policy check detected anomalies.`);
    process.exit(1);
  }
}

if (isDirectExecution(import.meta.url)) {
  if (process.argv.includes('--test')) {
    runSelfTest();
  } else {
    const filesToScan = process.argv.slice(2).filter(f => {
      if (f.startsWith('--') || !fs.existsSync(f)) return false;
      return !/(?:^|\/)\.agents\/hooks\/post-edit-policy-check\.js$/.test(f.replace(/\\/g, '/'));
    });
    /** @type {PolicyIssue[]} */
    let totalIssues = [];

    for (const file of filesToScan) {
      try {
        const content = fs.readFileSync(file, 'utf-8');
        const issues = checkFilePolicy(file, content);
        totalIssues = totalIssues.concat(issues);
      } catch { /* fallback: unreadable file skipped */ }
    }

    if (totalIssues.length > 0) {
      console.log(JSON.stringify({
        healthy: false,
        issues: totalIssues,
        summary: `Policy check found ${totalIssues.length} issue(s).`
      }, null, 2));

      const hasErrors = totalIssues.some(i => i.severity === 'ERROR');
      process.exit(hasErrors ? 1 : 0);
    } else {
      console.log(JSON.stringify({ healthy: true, issues: [] }));
      process.exit(0);
    }
  }
}
