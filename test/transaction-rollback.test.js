import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeTransaction, mergeManagedGitHook } from '../src/transaction.js';
import { generateGovernanceArchitectureWithReport } from '../src/generator.js';
import { allocateFleet } from '../src/fleet-manager.js';
import { buildMcpPlan } from '../src/mcp-engine.js';

/** @param {(name: string, fn: () => void) => void} runTest */
export function registerTransactionRollbackTests(runTest) {
  runTest('Transaction: Preserves custom Git hooks via fenced blocks, protects user edits, and rolls back on failure', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-tx-'));
    try {
      // 1. Fenced Git hook merge preserves Husky / custom commands
      const huskyPreCommit = '#!/bin/sh\nnpx husky-custom-check\n';
      const merged1 = mergeManagedGitHook(huskyPreCommit, 'node .agents/hooks/pre-tool-shell-guard.js --test || exit 1');
      assert.ok(merged1.includes('npx husky-custom-check'));
      assert.ok(merged1.includes('# >>> ISS-ENTERPRISE MANAGED START'));
      const merged2 = mergeManagedGitHook(merged1, 'node .agents/hooks/post-edit-policy-check.js --test || exit 1');
      assert.ok(merged2.includes('npx husky-custom-check'));
      assert.ok(merged2.includes('post-edit-policy-check.js'));
      assert.equal(merged2.includes('pre-tool-shell-guard.js'), false);

      // 2. Protects user-modified Agents.md unless --force is passed
      fs.mkdirSync(path.join(tmpDir, '.git', 'hooks'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'tx-app', dependencies: { next: '15.0.0' } }));
      generateGovernanceArchitectureWithReport(tmpDir, { archetype: 'CONTENT_SSG_PORTAL' }, allocateFleet([], 'gemini'), buildMcpPlan({}, 'gemini'));

      const customAgents = fs.readFileSync(path.join(tmpDir, 'Agents.md'), 'utf-8') + '\n## Custom User Section\nKeep me!\n';
      fs.writeFileSync(path.join(tmpDir, 'Agents.md'), customAgents, 'utf-8');

      const secondRun = generateGovernanceArchitectureWithReport(tmpDir, { archetype: 'CONTENT_SSG_PORTAL' }, allocateFleet([], 'gemini'), buildMcpPlan({}, 'gemini'));
      assert.ok(secondRun.skippedConflicts.some(c => c.relPath === 'Agents.md'));
      assert.ok(fs.readFileSync(path.join(tmpDir, 'Agents.md'), 'utf-8').includes('## Custom User Section'));

      // 3. Atomic rollback on post-write validation error
      const existingFile = path.join(tmpDir, 'keep.txt');
      fs.writeFileSync(existingFile, 'original-content', 'utf-8');
      assert.throws(() => {
        executeTransaction(tmpDir, [
          { relPath: 'keep.txt', content: 'mutated-content' },
          { relPath: 'new-orphan.txt', content: 'should-be-deleted' }
        ], {
          validate: () => { throw new Error('Simulated validation failure'); }
        });
      }, /Simulated validation failure/);

      assert.equal(fs.readFileSync(existingFile, 'utf-8'), 'original-content');
      assert.equal(fs.existsSync(path.join(tmpDir, 'new-orphan.txt')), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}
