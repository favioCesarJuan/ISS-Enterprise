import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrateLegacyStateToManifest, checkStngContractCompatibility } from '../src/manifest.js';
import { auditSpecDrift, buildColdReviewPacket } from '../src/spec-checker.js';

/** @param {(name: string, fn: () => void) => void} runTest */
export function registerUpgradeMigrationTests(runTest) {
  runTest('Upgrade, Contract Compatibility & SDD Traceability: Migrates legacy v2.1 state, blocks breaking contracts, and builds Cold Review packet', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-mig-'));
    try {
      // 1. Legacy v2.1 state migration
      fs.mkdirSync(path.join(tmpDir, '.agents/hooks'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, '.agents/project-context.json'), JSON.stringify({
        projectName: 'legacy-app',
        archetype: 'BACKEND_API_ONLY',
        stylingStrategy: 'HEADLESS_NO_UI',
        shieldRigidity: 'strict',
        interviewCompleted: true
      }));
      fs.writeFileSync(path.join(tmpDir, '.agents/framework-lock.json'), JSON.stringify({ framework: 'ISS-Enterprise', version: '2.1.0' }));
      fs.writeFileSync(path.join(tmpDir, '.agents/hooks/pre-tool-shell-guard.js'), 'console.log("ok");\n');

      const migrated = migrateLegacyStateToManifest(tmpDir);
      assert.ok(migrated);
      assert.equal(migrated.schemaVersion, '1.0');
      assert.equal(migrated.governance.rigidity, 'strict');
      assert.equal(migrated.contract.issVersion, '2.1.0');

      // 2. Contract compatibility rejects breaking major bump
      const incompat = checkStngContractCompatibility(tmpDir, migrated, { contractVersion: '2.0.0' });
      assert.equal(incompat.compatible, false);

      // 3. SDD test_files traceability & Cold Review packet
      fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'test'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'docs/designs'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'mig-test', type: 'module' }));
      fs.writeFileSync(path.join(tmpDir, 'src/auth.js'), 'export const ok = true;\n');
      fs.writeFileSync(path.join(tmpDir, 'test/auth.test.js'), '// REQ-001 auth\nimport assert from "node:assert/strict";\nassert.ok(true);\n');
      fs.writeFileSync(path.join(tmpDir, 'docs/designs/auth-flow.md'), `---
id: auth-flow
title: Auth Flow
status: APPROVED
target_files:
  - src/auth.js
test_files:
  - test/auth.test.js
verification_commands:
  - node test/auth.test.js
---
# Auth Flow
## 1. Problem & Objectives
## 2. Scope & Explicit Non-Goals
## 5. Verification & Acceptance Criteria
- [x] REQ-001: Auth verified
## 6. Cold Review Log
`);

      const drift = auditSpecDrift(tmpDir, { runTests: true });
      assert.equal(drift.ok, true);
      assert.equal(drift.testExecutions?.length, 1);
      assert.equal(drift.testExecutions?.[0].passed, true);

      const packet = buildColdReviewPacket(tmpDir, 'auth-flow');
      assert.equal(packet.isolationMode, 'ZERO_CONTEXT_READ_ONLY');
      assert.equal(packet.promptContract.readOnly, true);
      assert.ok(packet.testFiles['test/auth.test.js'].includes('REQ-001'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}
