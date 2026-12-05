/**
 * ==============================================================================
 * 📐 ISS-ENTERPRISE: DETERMINISTIC SDD SPEC CHECKER & DRIFT DETECTOR
 * ==============================================================================
 * Zero-dependency parser and structural drift validator for SDD specs
 * (docs/designs/*.md and frontmatter-enabled spec.md).
 * Validates status lifecycle, required Heilmeier/Cold Review sections,
 * referenced file existence, and post-approval modification staleness.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';

export const VALID_SPEC_STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'SUPERSEDED'];

export const REQUIRED_SDD_SECTIONS = [
  'Problem & Objectives',
  'Scope & Explicit Non-Goals',
  'Verification & Acceptance Criteria',
  'Cold Review Log'
];

const DEFAULT_STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_STALE_DRAFT_MS = 14 * 24 * 60 * 60 * 1000;
const BODY_PATH_REGEX = /`((?:src|apps|packages|bin|scripts|test|\.agents|config)\/[A-Za-z0-9._/\-]+)`/g;

/**
 * Parses YAML-like frontmatter and body references from a specification file.
 * @param {string} filePath
 * @param {string} [rootDir]
 * @returns {import('../types/index.d.ts').SpecFileReport}
 */
export function parseSpecDocument(filePath, rootDir = process.cwd()) {
  const absFile = path.resolve(filePath);
  const absRoot = path.resolve(rootDir);
  const content = fs.readFileSync(absFile, 'utf-8');
  const stat = fs.statSync(absFile);
  const relPath = path.relative(absRoot, absFile);

  /** @type {import('../types/index.d.ts').SpecFrontmatterMeta} */
  const meta = {
    id: null,
    title: null,
    status: null,
    track: null,
    author: null,
    reviewer: null,
    updated: null,
    target_files: [],
    test_files: [],
    verification_commands: []
  };

  let hasFrontmatter = false;
  let body = content;

  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (fmMatch) {
    hasFrontmatter = true;
    body = content.slice(fmMatch[0].length);
    const lines = fmMatch[1].split(/\r?\n/);
    /** @type {'target_files' | 'test_files' | 'verification_commands' | null} */
    let activeArrayKey = null;

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (!line.trim() || line.trim().startsWith('#')) continue;

      const arrHeader = line.trim().match(/^(target_files|test_files|verification_commands)\s*:\s*(\[\s*\])?$/);
      if (arrHeader) {
        activeArrayKey = arrHeader[2] ? null : /** @type {'target_files' | 'test_files' | 'verification_commands'} */ (arrHeader[1]);
        continue;
      }

      if (activeArrayKey && /^\s+-\s+/.test(rawLine)) {
        const item = rawLine
          .replace(/^\s+-\s+/, '')
          .replace(/\s+#.*$/, '')
          .trim()
          .replace(/^['"]|['"]$/g, '');
        if (item) {
          const targetArr = meta[activeArrayKey];
          if (Array.isArray(targetArr)) targetArr.push(item);
        }
        continue;
      }

      activeArrayKey = null;
      const kv = line.match(/^([A-Za-z0-9_]+)\s*:\s*(.*)$/);
      if (kv) {
        const key = kv[1];
        const val = kv[2].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '');
        if (key === 'id' || key === 'title' || key === 'status' || key === 'track' || key === 'author' || key === 'reviewer' || key === 'updated') {
          meta[key] = val || null;
        }
      }
    }
  }

  // Extract headings, requirement items, and repo-relative paths from the document body
  /** @type {string[]} */
  const headings = [];
  /** @type {Set<string>} */
  const bodyPaths = new Set();
  /** @type {import('../types/index.d.ts').SpecRequirementItem[]} */
  const requirements = [];

  for (const line of body.split(/\r?\n/)) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      headings.push(headingMatch[1].trim());
    }
    const reqMatch = line.match(/^\s*-\s*\[([ xX])\]\s*(REQ-[A-Za-z0-9_-]+)\s*:\s*(.+)$/);
    if (reqMatch) {
      requirements.push({
        checked: reqMatch[1].toLowerCase() === 'x',
        id: reqMatch[2],
        text: reqMatch[3].trim()
      });
    }
    if (/\bNEW\b/.test(line)) {
      continue;
    }
    BODY_PATH_REGEX.lastIndex = 0;
    let m;
    while ((m = BODY_PATH_REGEX.exec(line)) !== null) {
      bodyPaths.add(m[1]);
    }
  }

  const referencedFiles = Array.from(new Set([...meta.target_files, ...bodyPaths]));
  const missingSections = REQUIRED_SDD_SECTIONS.filter(
    req => !headings.some(h => h.toLowerCase().includes(req.toLowerCase()))
  );

  return {
    filePath: absFile,
    relPath,
    hasFrontmatter,
    meta,
    referencedFiles,
    missingSections,
    mtimeMs: stat.mtimeMs,
    requirements
  };
}

/**
 * Collects SDD specification files inside docs/designs/ and optional root spec.md.
 * @param {string} root
 * @returns {string[]}
 */
function discoverSpecFiles(root) {
  /** @type {string[]} */
  const files = [];
  const designsDir = path.join(root, 'docs', 'designs');

  if (fs.existsSync(designsDir) && fs.statSync(designsDir).isDirectory()) {
    /** @param {string} dir */
    const walk = (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          files.push(full);
        }
      }
    };
    walk(designsDir);
  }

  const rootSpec = path.join(root, 'spec.md');
  if (fs.existsSync(rootSpec) && fs.statSync(rootSpec).isFile()) {
    try {
      const head = fs.readFileSync(rootSpec, 'utf-8').slice(0, 1024);
      if (/^---\r?\n[\s\S]*?\bstatus\s*:/m.test(head)) {
        files.push(rootSpec);
      }
    } catch {}
  }

  return files;
}

const ALLOWED_TEST_BINARIES = new Set(['node', 'npm', 'pnpm', 'pytest', 'go', 'cargo', 'flutter', 'bun', 'vitest']);

/**
 * @param {string} root
 * @param {import('../types/index.d.ts').SpecFileReport} parsed
 * @param {{ warnings: string[], failures: string[], notVerified: string[], passed: string[], testExecutions: Array<{ spec: string, command: string, passed: boolean, exitCode: number }> }} buckets
 * @param {boolean} runTests
 */
function verifySpecTestTraceability(root, parsed, buckets, runTests) {
  const testFiles = parsed.meta.test_files || [];
  if (testFiles.length === 0) {
    buckets.warnings.push(`Approved spec '${parsed.relPath}' declares no test_files for behavioral traceability.`);
    return;
  }

  /** @type {string[]} */
  const existingTestContents = [];
  for (const tf of testFiles) {
    const resolvedTf = path.resolve(root, tf);
    const insideRoot = resolvedTf === root || resolvedTf.startsWith(root + path.sep);
    if (!insideRoot || !fs.existsSync(resolvedTf)) {
      buckets.failures.push(`Spec test drift in '${parsed.relPath}': declared test_file '${tf}' does not exist.`);
      continue;
    }
    existingTestContents.push(fs.readFileSync(resolvedTf, 'utf-8'));
  }

  if (existingTestContents.length > 0) {
    const combined = existingTestContents.join('\n');
    const targetBasenames = parsed.meta.target_files.map(f => path.basename(f, path.extname(f))).filter(Boolean);
    const reqIds = (parsed.requirements || []).map(r => r.id);
    const hasLink = targetBasenames.some(b => combined.includes(b)) || reqIds.some(id => combined.includes(id));
    if (!hasLink && (targetBasenames.length > 0 || reqIds.length > 0)) {
      buckets.warnings.push(`Spec '${parsed.relPath}' test_files do not reference declared target_files or REQ-IDs.`);
    }
  }

  const verCmds = parsed.meta.verification_commands || [];
  if (!runTests || verCmds.length === 0) {
    buckets.notVerified.push(`Spec '${parsed.relPath}' behavioral tests not executed (pass --run-tests with verification_commands).`);
    return;
  }

  for (const cmdLine of verCmds) {
    const parts = cmdLine.trim().split(/\s+/).filter(Boolean);
    const bin = parts[0];
    if (!bin || !ALLOWED_TEST_BINARIES.has(bin)) {
      buckets.warnings.push(`Spec '${parsed.relPath}' skipped non-allowlisted verification command '${cmdLine}'.`);
      continue;
    }
    try {
      execFileSync(bin, parts.slice(1), { cwd: root, stdio: 'ignore', timeout: 20000 });
      buckets.testExecutions.push({ spec: parsed.relPath, command: cmdLine, passed: true, exitCode: 0 });
      buckets.passed.push(`Spec '${parsed.relPath}' verification command passed: ${cmdLine}`);
    } catch {
      buckets.testExecutions.push({ spec: parsed.relPath, command: cmdLine, passed: false, exitCode: 1 });
      buckets.failures.push(`Spec '${parsed.relPath}' verification command failed: ${cmdLine}`);
    }
  }
}

/**
 * Runs deterministic structural, path-drift, and behavioral test-traceability checks on SDD specs.
 * @param {string} [rootDir]
 * @param {import('../types/index.d.ts').SpecAuditOptions} [options]
 * @returns {import('../types/index.d.ts').SpecDriftReport}
 */
export function auditSpecDrift(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const staleThresholdMs = options.staleThresholdMs ?? DEFAULT_STALE_THRESHOLD_MS;
  const staleDraftMs = options.staleDraftMs ?? DEFAULT_STALE_DRAFT_MS;

  const specFiles = discoverSpecFiles(root);
  /** @type {string[]} */
  const passed = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const failures = [];
  /** @type {string[]} */
  const notVerified = [];
  /** @type {Array<{ spec: string, command: string, passed: boolean, exitCode: number }>} */
  const testExecutions = [];
  /** @type {import('../types/index.d.ts').SpecFileReport[]} */
  const specs = [];

  if (specFiles.length === 0) {
    return { ok: true, specsFound: 0, specs, passed, warnings, failures, notVerified, testExecutions };
  }

  for (const filePath of specFiles) {
    const parsed = parseSpecDocument(filePath, root);
    specs.push(parsed);

    const status = String(parsed.meta.status || '').trim().toUpperCase();
    if (!status || !VALID_SPEC_STATUSES.includes(status)) {
      failures.push(`Spec '${parsed.relPath}' has invalid or missing status ('${parsed.meta.status || 'none'}').`);
      continue;
    }

    if (status === 'SUPERSEDED') {
      passed.push(`Spec '${parsed.relPath}' (SUPERSEDED) archived.`);
      continue;
    }

    if (status === 'APPROVED') {
      if (parsed.referencedFiles.length === 0) {
        warnings.push(`Approved spec '${parsed.relPath}' declares no target_files or repo-relative paths.`);
        continue;
      }

      let missingCount = 0;
      for (const ref of parsed.referencedFiles) {
        const resolvedRef = path.resolve(root, ref);
        const insideRoot = resolvedRef === root || resolvedRef.startsWith(root + path.sep);
        if (!insideRoot) {
          failures.push(`Spec drift in '${parsed.relPath}': referenced path '${ref}' escapes project root.`);
          missingCount++;
          continue;
        }
        if (!fs.existsSync(resolvedRef)) {
          failures.push(`Spec drift in '${parsed.relPath}': referenced path '${ref}' does not exist on disk.`);
          missingCount++;
          continue;
        }
        const refStat = fs.statSync(resolvedRef);
        if (refStat.mtimeMs - parsed.mtimeMs > staleThresholdMs) {
          warnings.push(`Potential spec staleness in '${parsed.relPath}': '${ref}' was modified after spec update; consider zero-context drift review.`);
        }
      }

      if (missingCount === 0) {
        passed.push(`Spec '${parsed.relPath}' (APPROVED): ${parsed.referencedFiles.length} referenced path(s) verified on disk.`);
      }
      verifySpecTestTraceability(root, parsed, { warnings, failures, notVerified, passed, testExecutions }, Boolean(options.runTests));
      continue;
    }

    // DRAFT or IN_REVIEW
    if (parsed.missingSections.length > 0) {
      warnings.push(`Spec '${parsed.relPath}' (${status}) is missing SDD section(s): ${parsed.missingSections.join(', ')}.`);
    } else {
      passed.push(`Spec '${parsed.relPath}' (${status}) conforms to SDD template structure.`);
    }

    if (Date.now() - parsed.mtimeMs > staleDraftMs) {
      warnings.push(`Spec '${parsed.relPath}' has been in ${status} without updates.`);
    }
  }

  return {
    ok: failures.length === 0,
    specsFound: specs.length,
    specs,
    passed,
    warnings,
    failures,
    notVerified,
    testExecutions
  };
}

/**
 * Generates a canonical SDD specification template under docs/designs/<slug>.md.
 * @param {string} [targetDir]
 * @param {string} [slug]
 * @param {import('../types/index.d.ts').CreateSpecOptions} [options]
 * @returns {import('../types/index.d.ts').CreateSpecResult}
 */
export function createSpecTemplate(targetDir = process.cwd(), slug = '', options = {}) {
  const rawSlug = String(slug || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-');
  let start = 0;
  let end = rawSlug.length;
  while (start < end && rawSlug[start] === '-') start++;
  while (end > start && rawSlug[end - 1] === '-') end--;
  const sanitizedSlug = rawSlug.slice(start, end);

  if (!sanitizedSlug) {
    throw new Error('Invalid spec slug: must contain at least one alphanumeric character.');
  }

  const root = path.resolve(targetDir);
  const designsDir = path.join(root, 'docs', 'designs');
  const fullPath = path.resolve(designsDir, `${sanitizedSlug}.md`);
  if (!fullPath.startsWith(designsDir + path.sep)) {
    throw new Error('Invalid spec target path.');
  }

  const relPath = path.relative(root, fullPath);
  const isDryRun = Boolean(options.dryRun);

  if (fs.existsSync(fullPath) && !options.force) {
    throw new Error(`Spec already exists at '${relPath}'. Use --force to overwrite.`);
  }

  const today = new Date().toISOString().slice(0, 10);
  const title = options.title || sanitizedSlug.replace(/-/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
  const track = options.track || 'VITAL_LOGIC';
  const targetFiles = Array.isArray(options.targetFiles) && options.targetFiles.length > 0
    ? options.targetFiles
    : ['src/example/module.js'];

  const content = `---
id: ${sanitizedSlug}
title: ${title}
status: DRAFT
track: ${track}
author: Lead AI Orchestrator
reviewer: Meta-Critic Evaluator (Zero-Context)
updated: ${today}
target_files:
${targetFiles.map(f => `  - ${f}`).join('\n')}
test_files: []
verification_commands: []
---

# ${title}

> **Lifecycle**: \`DRAFT -> IN_REVIEW -> APPROVED -> SUPERSEDED\`

## 1. Problem & Objectives (Heilmeier Core)
- **Objective**: State what this change achieves without jargon.
- **Current Baseline & Failure**: Current state and exact gap/failure being solved.
- **Proposed Mechanism**: Core design decision and why it succeeds.

## 2. Scope & Explicit Non-Goals
- **In Scope**:
  - Concrete deliverables.
- **Out of Scope (Non-Goals)**:
  - Explicit exclusions to prevent scope creep.

## 3. Target Files & Interface Contracts
| File Path | Action (\`MODIFY\` \\| \`NEW\`) | Contract / Exported Symbols |
| :--- | :--- | :--- |
${targetFiles.map(f => `| \`${f}\` | \`MODIFY\` | Describe exported functions / behavior |`).join('\n')}

## 4. Risks, Failure Modes & Edge Cases
- **Offline / Missing Binaries**: Fallback behavior.
- **Malformed Inputs / Boundary Conditions**: Validation rules and error paths.

## 5. Verification & Acceptance Criteria
- [ ] REQ-001: Core behavior and edge cases verified by automated tests.
- Exact runnable test/audit commands (e.g., \`node --test\`, \`node ./bin/iss.js doctor\`).

## 6. Cold Review Log (Zero-Context Gates)
- **Gate 1 (Paraphrase)**: \`PENDING\`
- **Gate 2 (Adversarial & Heilmeier)**: \`PENDING\`
- **Gate 3 (Implementation Readiness)**: \`PENDING\`
- **Human Sign-Off (\`APPROVED\`)**: \`PENDING\`
`;

  if (!isDryRun) {
    fs.mkdirSync(designsDir, { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf-8');
  }

  return {
    slug: sanitizedSlug,
    relPath,
    fullPath,
    dryRun: isDryRun,
    content
  };
}

/**
 * Builds an isolated ZERO_CONTEXT_READ_ONLY Cold Review packet for an SDD spec.
 * Contains only the spec, git diffs of target_files, declared test_files, and drift report.
 * @param {string} [rootDir]
 * @param {string} [slug]
 * @returns {import('../types/index.d.ts').ColdReviewPacket}
 */
export function buildColdReviewPacket(rootDir = process.cwd(), slug = '') {
  const root = path.resolve(rootDir);
  const cleanSlug = String(slug || '').replace(/\.md$/i, '');
  const specPath = cleanSlug === 'spec'
    ? path.join(root, 'spec.md')
    : path.join(root, 'docs', 'designs', `${cleanSlug}.md`);

  if (!fs.existsSync(specPath)) {
    throw new Error(`Spec not found at '${path.relative(root, specPath)}'.`);
  }

  const parsed = parseSpecDocument(specPath, root);
  const specContent = fs.readFileSync(specPath, 'utf-8');
  /** @type {Record<string, string>} */
  const targetDiffs = {};
  for (const tf of parsed.meta.target_files) {
    try {
      const diff = execFileSync('git', ['diff', 'HEAD', '--', tf], { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
      targetDiffs[tf] = diff || '(no uncommitted diff)';
    } catch {
      targetDiffs[tf] = '(git diff unavailable)';
    }
  }

  /** @type {Record<string, string>} */
  const testFiles = {};
  for (const tf of parsed.meta.test_files || []) {
    const abs = path.resolve(root, tf);
    if (fs.existsSync(abs)) testFiles[tf] = fs.readFileSync(abs, 'utf-8');
  }

  return {
    isolationMode: 'ZERO_CONTEXT_READ_ONLY',
    specPath: parsed.relPath,
    specContent,
    meta: parsed.meta,
    targetDiffs,
    testFiles,
    driftReport: auditSpecDrift(root),
    promptContract: {
      readOnly: true,
      zeroContext: true,
      requiredVerdictFormat: 'JSON { gate1_paraphrase: "PASS|ABORT", gate2_adversarial: "PASS|ABORT", gate3_readiness: "PASS|ABORT", findings: string[] }'
    }
  };
}
