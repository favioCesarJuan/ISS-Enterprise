/**
 * ==============================================================================
 * 🔄 ISS-ENTERPRISE: TRANSACTIONAL DEPLOYMENT & ROLLBACK ENGINE
 * ==============================================================================
 * Provides atomic file deployment with:
 * - Pre-flight inventory & SHA-256 conflict detection
 * - Fenced Git hook merging (preserves Husky / custom user hooks)
 * - Custom Markdown block preservation (<!-- ISS:USER-CUSTOM:START -->)
 * - Temporary backup + post-write validation + automatic rollback on failure
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import { computeSha256 } from './manifest.js';

/**
 * @typedef {'managed' | 'merge' | 'preserve-user'} FileOwnership
 * @typedef {'CREATE' | 'UPDATE' | 'UNCHANGED' | 'MERGE' | 'SKIP_CONFLICT'} PlanAction
 * @typedef {{
 *   relPath: string,
 *   content: string,
 *   mode?: number,
 *   ownership?: FileOwnership,
 *   mergeFn?: (existing: string, incoming: string) => string
 * }} FileOperation
 * @typedef {{
 *   relPath: string,
 *   action: PlanAction,
 *   ownership: FileOwnership,
 *   content: string,
 *   mode?: number,
 *   sha256: string,
 *   reason?: string
 * }} PlannedOperation
 */

/**
 * Merges a managed shell snippet into an existing Git hook using fenced markers.
 * Preserves any pre-existing user or Husky commands outside the fenced block.
 * @param {string | null} existingContent
 * @param {string} managedBody
 * @param {string} [markerId]
 * @returns {string}
 */
export function mergeManagedGitHook(existingContent, managedBody, markerId = 'ISS-ENTERPRISE') {
  const startMark = `# >>> ${markerId} MANAGED START`;
  const endMark = `# <<< ${markerId} MANAGED END`;
  const cleanBody = managedBody.replace(/^#!\/bin\/sh\r?\n/, '').trim();
  const fenced = `${startMark}\n${cleanBody}\n${endMark}`;

  if (!existingContent || !existingContent.trim()) {
    return `#!/bin/sh\n${fenced}\n`;
  }

  const startIdx = existingContent.indexOf(startMark);
  const endIdx = existingContent.indexOf(endMark);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx).trimEnd();
    const after = existingContent.slice(endIdx + endMark.length).trimStart();
    const parts = [before, fenced, after].filter(Boolean);
    return parts.join('\n\n') + '\n';
  }

  return existingContent.trimEnd() + '\n\n' + fenced + '\n';
}

/**
 * Preserves `<!-- ISS:USER-CUSTOM:START --> ... <!-- ISS:USER-CUSTOM:END -->` blocks across updates.
 * @param {string | null} existingContent
 * @param {string} newContent
 * @returns {string}
 */
export function mergePreservedMarkdown(existingContent, newContent) {
  if (!existingContent) return newContent;
  const match = existingContent.match(/<!--\s*ISS:USER-CUSTOM:START\s*-->[\s\S]*?<!--\s*ISS:USER-CUSTOM:END\s*-->/);
  if (!match) return newContent;
  if (newContent.includes(match[0])) return newContent;
  return newContent.trimEnd() + '\n\n' + match[0] + '\n';
}

/**
 * Plans file operations against disk state and previous managed checksums.
 * @param {string} rootDir
 * @param {FileOperation[]} operations
 * @param {{ previousChecksums?: Record<string, string>, force?: boolean }} [options]
 * @returns {PlannedOperation[]}
 */
export function planTransaction(rootDir, operations, options = {}) {
  const root = path.resolve(rootDir);
  const prev = options.previousChecksums || {};
  const force = Boolean(options.force);
  /** @type {PlannedOperation[]} */
  const plan = [];

  for (const op of operations) {
    const ownership = op.ownership || 'managed';
    const fullPath = path.join(root, op.relPath);
    const exists = fs.existsSync(fullPath);

    if (!exists) {
      const normalized = op.content.trimEnd() + '\n';
      plan.push({ relPath: op.relPath, action: 'CREATE', ownership, content: normalized, mode: op.mode, sha256: computeSha256(normalized) });
      continue;
    }

    const existingContent = fs.readFileSync(fullPath, 'utf-8');
    const existingHash = computeSha256(existingContent);

    if (ownership === 'preserve-user' && !force) {
      plan.push({ relPath: op.relPath, action: 'SKIP_CONFLICT', ownership, content: existingContent, sha256: existingHash, reason: 'User-owned file preserved' });
      continue;
    }

    const finalContent = (ownership === 'merge' && op.mergeFn)
      ? op.mergeFn(existingContent, op.content)
      : (op.relPath.endsWith('.md') ? mergePreservedMarkdown(existingContent, op.content) : op.content);
    const normalized = finalContent.trimEnd() + '\n';
    const nextHash = computeSha256(normalized);

    if (existingHash === nextHash) {
      plan.push({ relPath: op.relPath, action: 'UNCHANGED', ownership, content: normalized, mode: op.mode, sha256: existingHash });
      continue;
    }

    if (ownership === 'managed' && !force && prev[op.relPath] && prev[op.relPath] !== existingHash) {
      plan.push({ relPath: op.relPath, action: 'SKIP_CONFLICT', ownership, content: existingContent, sha256: existingHash, reason: 'Modified manually since last ISS deployment (use --force to overwrite)' });
      continue;
    }

    plan.push({
      relPath: op.relPath,
      action: ownership === 'merge' ? 'MERGE' : 'UPDATE',
      ownership,
      content: normalized,
      mode: op.mode,
      sha256: nextHash
    });
  }

  return plan;
}

/** @param {string} root @param {string} targetDir @param {Set<string>} createdDirs */
function ensureDirTracked(root, targetDir, createdDirs) {
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
    createdDirs.add(root);
  }
  if (fs.existsSync(targetDir)) return;
  const rel = path.relative(root, targetDir);
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = root;
  for (const part of parts) {
    cur = path.join(cur, part);
    if (!fs.existsSync(cur)) {
      fs.mkdirSync(cur);
      createdDirs.add(cur);
    }
  }
}

/**
 * Executes planned file operations transactionally with backup and automatic rollback.
 * @param {string} rootDir
 * @param {FileOperation[]} operations
 * @param {{
 *   previousChecksums?: Record<string, string>,
 *   force?: boolean,
 *   dryRun?: boolean,
 *   keepBackup?: boolean,
 *   validate?: (writtenRelPaths: string[]) => void
 * }} [options]
 * @returns {{
 *   dryRun: boolean,
 *   plan: PlannedOperation[],
 *   written: string[],
 *   skippedConflicts: Array<{ relPath: string, reason: string }>,
 *   managedFiles: Record<string, import('../types/index.d.ts').ManagedFileEntry>,
 *   rolledBack: boolean
 * }}
 */
export function executeTransaction(rootDir, operations, options = {}) {
  const root = path.resolve(rootDir);
  const plan = planTransaction(root, operations, options);
  const skippedConflicts = plan
    .filter(p => p.action === 'SKIP_CONFLICT')
    .map(p => ({ relPath: p.relPath, reason: p.reason || 'Conflict detected' }));

  const nowIso = new Date().toISOString();
  /** @type {Record<string, import('../types/index.d.ts').ManagedFileEntry>} */
  const managedFiles = {};
  for (const item of plan) {
    managedFiles[item.relPath] = { sha256: item.sha256, ownership: item.ownership, updatedAt: nowIso };
  }

  if (options.dryRun) {
    return { dryRun: true, plan, written: [], skippedConflicts, managedFiles, rolledBack: false };
  }

  const backupDir = path.join(root, '.agents', `.tx-backup.${Date.now()}`);
  /** @type {Array<{ fullPath: string, backupPath: string }>} */
  const backedUp = [];
  /** @type {string[]} */
  const createdNew = [];
  /** @type {Set<string>} */
  const createdDirs = new Set();
  /** @type {string[]} */
  const written = [];

  try {
    for (const item of plan) {
      if (item.action === 'UNCHANGED' || item.action === 'SKIP_CONFLICT') continue;
      const fullPath = path.join(root, item.relPath);
      ensureDirTracked(root, path.dirname(fullPath), createdDirs);

      if (fs.existsSync(fullPath)) {
        const bPath = path.join(backupDir, item.relPath);
        fs.mkdirSync(path.dirname(bPath), { recursive: true });
        fs.copyFileSync(fullPath, bPath);
        backedUp.push({ fullPath, backupPath: bPath });
      } else {
        createdNew.push(fullPath);
      }

      fs.writeFileSync(fullPath, item.content, item.mode ? { mode: item.mode, encoding: 'utf-8' } : 'utf-8');
      written.push(item.relPath);
    }

    if (typeof options.validate === 'function') {
      options.validate(written);
    }

    if (!options.keepBackup && fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    return { dryRun: false, plan, written, skippedConflicts, managedFiles, rolledBack: false };
  } catch (err) {
    for (const b of backedUp) {
      try { fs.copyFileSync(b.backupPath, b.fullPath); } catch { /* fallback: best-effort restore */ }
    }
    for (const f of createdNew) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* fallback: best-effort cleanup */ }
    }
    for (const d of Array.from(createdDirs).sort((a, b) => b.length - a.length)) {
      try {
        if (fs.existsSync(d) && fs.readdirSync(d).length === 0) fs.rmdirSync(d);
      } catch { /* fallback: non-empty dir preserved */ }
    }
    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    const wrapped = err instanceof Error ? err : new Error(String(err));
    /** @type {Error & { rolledBack?: boolean }} */ (wrapped).rolledBack = true;
    throw wrapped;
  }
}
