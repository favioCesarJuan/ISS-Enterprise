import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  normalizeHookPayload,
  formatHookOutput,
  loadEffectivePolicy,
  isRuleActive
} from '../.agents/hooks/policy-loader.js';
import { evaluateSecurity } from '../.agents/hooks/pre-tool-shell-guard.js';
import { evaluateCircuit } from '../.agents/hooks/edit-circuit-breaker.js';
import { evaluateCommitShellCommand } from '../.agents/hooks/git-commit-guard.js';
import { checkFilePolicy } from '../.agents/hooks/post-edit-policy-check.js';
import { checkFileLegalCompliance } from '../.agents/hooks/post-edit-legal-check.js';
import { checkStyleFile } from '../.agents/hooks/pre-commit-style-guard.js';
import { checkAndAutoUpdate } from '../.agents/hooks/session-auto-update.js';
import { detectProject } from '../src/detector.js';
import { allocateFleet } from '../src/fleet-manager.js';
import { buildMcpPlan } from '../src/mcp-engine.js';
import { generateGovernanceArchitecture } from '../src/generator.js';
import { createSpecTemplate } from '../src/spec-checker.js';
import { runColdReview } from '../src/cold-reviewer.js';

/**
 * @param {(name: string, fn: () => void) => void} runTest
 * @param {(name: string, fn: () => Promise<void>) => Promise<void>} runAsyncTest
 */
export async function registerInteroperabilityAndPacksTests(runTest, runAsyncTest) {
  runTest('Interoperability: Normalizes Claude Code PreToolUse payloads, formats exit-2 deny JSON, and merges .claude/settings.json + .cursor/*.mdc', () => {
    const shellNorm = normalizeHookPayload({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'rm -rf /' }
    });
    assert.equal(shellNorm.isClaudeCode, true);
    assert.equal(shellNorm.kind, 'shell');
    assert.equal(shellNorm.command, 'rm -rf /');

    const shellVerdict = evaluateSecurity({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'rm -rf /' }
    });
    assert.equal(shellVerdict.allowed, false);

    const out = formatHookOutput(shellVerdict);
    assert.equal(out.exitCode, 2);
    const parsedOut = JSON.parse(out.json);
    assert.equal(parsedOut.continue, false);
    assert.equal(parsedOut.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.equal(parsedOut.hookSpecificOutput.permissionDecision, 'deny');

    // Live CLI stdin check with Claude Code schema
    const cliRun = spawnSync(process.execPath, [path.resolve('.agents/hooks/pre-tool-shell-guard.js')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: '/etc/passwd' } }),
      encoding: 'utf-8'
    });
    assert.equal(cliRun.status, 2);
    assert.equal(JSON.parse(cliRun.stdout.trim()).hookSpecificOutput.permissionDecision, 'deny');

    // Commit guard + circuit breaker accept Claude Code tool names
    assert.equal(evaluateCommitShellCommand({ tool_name: 'Bash', tool_input: { command: 'git commit -m "wip"' } }).allowed, false);
    const tmpCb = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-cb-claude-'));
    try {
      const cbRes = evaluateCircuit({ tool_name: 'Edit', tool_input: { file_path: 'src/app.js' } }, { rootDir: tmpCb, maxThreshold: 2 });
      assert.equal(cbRes.allowed, true);
      assert.equal(cbRes.count, 1);

      // Generator emits .claude/settings.json (preserving existing keys) and .cursor/rules/iss-governance.mdc
      const projDir = path.join(tmpCb, 'claude-cursor-app');
      fs.mkdirSync(path.join(projDir, '.claude'), { recursive: true });
      fs.writeFileSync(path.join(projDir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { next: '15.0.0' } }));
      fs.writeFileSync(path.join(projDir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Read'] }, hooks: { PreToolUse: [{ matcher: 'WebFetch', hooks: [] }] } }));

      const prof = detectProject(projDir);
      generateGovernanceArchitecture(projDir, prof, allocateFleet([], 'anthropic'), buildMcpPlan(prof.techStack, 'anthropic'));

      assert.ok(fs.existsSync(path.join(projDir, '.cursor/rules/iss-governance.mdc')));
      assert.ok(fs.existsSync(path.join(projDir, '.cursorrules')));
      const mergedClaude = JSON.parse(fs.readFileSync(path.join(projDir, '.claude/settings.json'), 'utf-8'));
      assert.deepEqual(mergedClaude.permissions.allow, ['Read']);
      assert.ok(mergedClaude.hooks.PreToolUse.some((/** @type {{ matcher: string }} */ h) => h.matcher === 'Bash'));
      assert.ok(mergedClaude.hooks.PreToolUse.some((/** @type {{ matcher: string }} */ h) => h.matcher === 'Write|Edit|MultiEdit'));
      assert.ok(mergedClaude.hooks.PreToolUse.some((/** @type {{ matcher: string }} */ h) => h.matcher === 'WebFetch'));
    } finally {
      fs.rmSync(tmpCb, { recursive: true, force: true });
    }
  });

  runTest('Rule Packs & Zero False Positives: Honors rulePacks, disabledRules, and exempts test/** from NO_TAILWIND_IMPORT', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-packs-'));
    try {
      fs.mkdirSync(path.join(tmpDir, '.agents'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, '.agents/.env'), 'ISS_RULE_PACKS=core,security,kiss\nDISABLED_RULES=KISS_SWALLOWED_ERROR,NO_RAW_CONSOLE_LOG_PRODUCTION\n');

      const policy = loadEffectivePolicy(tmpDir);
      assert.equal(isRuleActive('NO_CONTINUOUS_POLLING', policy, 'core'), true);
      assert.equal(isRuleActive('LEGAL_EXTERNAL_GOOGLE_FONTS', policy, 'legal'), false);
      assert.equal(isRuleActive('SLOP-04', policy, 'ui-slop'), false);
      assert.equal(isRuleActive('KISS_SWALLOWED_ERROR', policy, 'kiss'), false);

      const issues = checkFilePolicy('src/service.js', 'export function x() { try { console.log(1); } catch {} }\n', { rootDir: tmpDir });
      assert.equal(issues.length, 0);

      // Legal and UI slop packs disabled cleanly
      assert.equal(checkFileLegalCompliance('src/Layout.astro', '<link href="https://fonts.googleapis.com/css2?family=Inter" />', { rootDir: tmpDir }).length, 0);
      assert.equal(checkStyleFile('src/landing.css', 'body { background: #FAF8F5; font-family: "Instrument Serif"; }', { rootDir: tmpDir }).passed, true);

      // NO_TAILWIND_IMPORT does not false-positive inside test/** files or string literals
      const twSample = "import { twMerge } from 'tailwindcss';\n";
      assert.equal(checkFilePolicy('test/tailwind-fixture.test.js', twSample).some(i => i.ruleId === 'NO_TAILWIND_IMPORT'), false);
      assert.equal(checkFilePolicy('src/real.tsx', twSample).some(i => i.ruleId === 'NO_TAILWIND_IMPORT'), true);

      // Supply-chain gate blocks invalid JS syntax in quarantined hook & dynamic Function backdoor
      const upDir = path.join(tmpDir, 'upstream-bad');
      const tgtDir = path.join(tmpDir, 'target-safe');
      fs.mkdirSync(path.join(upDir, '.agents/hooks'), { recursive: true });
      fs.mkdirSync(path.join(tgtDir, '.agents/hooks'), { recursive: true });
      fs.writeFileSync(path.join(upDir, 'package.json'), JSON.stringify({ name: 'iss-enterprise', version: '2.9.0' }));
      fs.writeFileSync(path.join(upDir, '.agents/hooks/pre-tool-shell-guard.js'), 'export const ok = true;\n');
      fs.writeFileSync(path.join(upDir, '.agents/hooks/bad-hook.js'), 'const x = new Function("return 1");\n');
      fs.writeFileSync(path.join(tgtDir, '.agents/framework-lock.json'), JSON.stringify({ framework: 'ISS-Enterprise', version: '2.6.0' }));

      const blocked = checkAndAutoUpdate(tgtDir, { source: upDir, force: true });
      assert.equal(blocked.status, 'blocked');
      assert.equal(blocked.reason, 'SECURITY_GATE_FAILED');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runAsyncTest('Executable Cold Review: Evaluates 3-gate PASS and ABORT verdicts deterministically via CLI and API', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-cold-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'test'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'src/billing.js'), 'export const charge = () => true;\n');
      fs.writeFileSync(path.join(tmpDir, 'test/billing.test.js'), '// REQ-001 charge\n');

      // 1. Draft template without test_files triggers ABORT on Gate 3
      createSpecTemplate(tmpDir, 'unready-spec', { targetFiles: ['src/billing.js'] });
      const abortRes = await runColdReview(tmpDir, 'unready-spec');
      assert.equal(abortRes.verdict, 'ABORT');
      assert.equal(abortRes.gates[2].passed, false);

      // 2. Complete spec referencing real target + existing test triggers PASS across all 3 gates
      fs.writeFileSync(path.join(tmpDir, 'docs/designs/billing-flow.md'), `---
id: billing-flow
title: Billing Flow
status: APPROVED
target_files:
  - src/billing.js
test_files:
  - test/billing.test.js
verification_commands:
  - node --test
---

# Billing Flow
## 1. Problem & Objectives (Heilmeier Core)
Idempotent charge execution without duplicate gateway settlement across transient retries or webhook replays.

## 2. Scope & Explicit Non-Goals
- Out of Scope (Non-Goals): Subscription proration UI.

## 5. Verification & Acceptance Criteria
- [ ] REQ-001: Idempotent charge passes tests.

## 6. Cold Review Log
- Gate 1: PASS
`);
      const passRes = await runColdReview(tmpDir, 'billing-flow');
      assert.equal(passRes.verdict, 'PASS');
      assert.ok(passRes.gates.every(g => g.passed));

      const cliOut = execFileSync(process.execPath, [path.resolve('bin/iss.js'), 'spec', 'review', 'billing-flow', tmpDir, '--json'], { encoding: 'utf-8' });
      assert.equal(JSON.parse(cliOut).verdict, 'PASS');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  runTest('Self-Governance Dogfooding: ISS-Enterprise passes post-edit-policy-check across src/*.js, .agents/hooks/*.js, and bin/iss.js with 0 issues', () => {
    const repoRoot = path.resolve('.');
    const targets = [
      path.join(repoRoot, 'bin/iss.js'),
      ...fs.readdirSync(path.join(repoRoot, 'src')).filter(f => f.endsWith('.js')).map(f => path.join(repoRoot, 'src', f)),
      ...fs.readdirSync(path.join(repoRoot, '.agents/hooks')).filter(f => f.endsWith('.js') && f !== 'post-edit-policy-check.js').map(f => path.join(repoRoot, '.agents/hooks', f))
    ];
    /** @type {Array<{ file: string, ruleId: string, message: string }>} */
    const allIssues = [];
    for (const full of targets) {
      const rel = path.relative(repoRoot, full);
      allIssues.push(...checkFilePolicy(rel, fs.readFileSync(full, 'utf-8'), { rootDir: repoRoot }));
    }
    assert.deepEqual(allIssues, []);
  });
}
