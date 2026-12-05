import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { detectProject, ARCHETYPES } from '../src/detector.js';
import { allocateFleet } from '../src/fleet-manager.js';
import { buildMcpPlan } from '../src/mcp-engine.js';
import { generateGovernanceArchitecture } from '../src/generator.js';
import { runGovernanceAudit } from '../src/auditor.js';

/** @param {(name: string, fn: () => void) => void} runTest */
export function registerE2eClosedLoopTests(runTest) {
  runTest('E2E Closed-Loop: Astro SSG, NestJS API, and Python RAG enforce manifest policies without env vars', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-e2e-loop-'));
    try {
      // 1. Astro SSG (Tailwind permitted, Standard rigidity, UI surface)
      const astroDir = path.join(tmpRoot, 'astro-portal');
      fs.mkdirSync(path.join(astroDir, '.git', 'hooks'), { recursive: true });
      fs.writeFileSync(path.join(astroDir, 'package.json'), JSON.stringify({ name: 'astro-portal', dependencies: { astro: '^5.0.0', tailwindcss: '^4.0.0' } }));
      fs.writeFileSync(path.join(astroDir, 'astro.config.mjs'), 'export default {};\n');

      const astroProf = detectProject(astroDir);
      assert.equal(astroProf.archetype, ARCHETYPES.CONTENT_SSG_PORTAL);
      generateGovernanceArchitecture(astroDir, { ...astroProf, styling_strategy: 'MIXED_CSS_TAILWIND', shield_rigidity: 'Standard' }, allocateFleet([], 'gemini'), buildMcpPlan(astroProf.techStack, 'gemini'));

      assert.ok(fs.existsSync(path.join(astroDir, '.agents/governance.manifest.json')));
      assert.ok(fs.existsSync(path.join(astroDir, '.agents/hooks/pre-commit-style-guard.js')));

      const twSample = "import { twMerge } from '" + "tailwindcss';";
      const astroPolicyOut = execFileSync(process.execPath, [
        '--input-type=module', '-e',
        `import { checkFilePolicy } from './.agents/hooks/post-edit-policy-check.js'; console.log(JSON.stringify(checkFilePolicy('src/Hero.tsx', ${JSON.stringify(twSample)})));`
      ], { cwd: astroDir, encoding: 'utf-8' });
      const astroIssues = JSON.parse(astroPolicyOut.trim());
      assert.equal(astroIssues.some((/** @type {{ ruleId: string }} */ i) => i.ruleId === 'NO_TAILWIND_IMPORT'), false);
      assert.equal(runGovernanceAudit(astroDir, { fast: true }).ok, true);

      // 2. NestJS Backend API (Strict rigidity, Strict No Tailwind)
      const nestDir = path.join(tmpRoot, 'nest-api');
      fs.mkdirSync(path.join(nestDir, '.git', 'hooks'), { recursive: true });
      fs.writeFileSync(path.join(nestDir, 'package.json'), JSON.stringify({ name: 'nest-api', dependencies: { '@nestjs/core': '^11.0.0' } }));
      fs.writeFileSync(path.join(nestDir, 'nest-cli.json'), '{}');

      const nestProf = detectProject(nestDir);
      assert.equal(nestProf.archetype, ARCHETYPES.BACKEND_API_ONLY);
      generateGovernanceArchitecture(nestDir, { ...nestProf, styling_strategy: 'STRICT_NO_TAILWIND', shield_rigidity: 'Strict' }, allocateFleet([], 'anthropic'), buildMcpPlan(nestProf.techStack, 'anthropic'));

      const shellVerdict = JSON.parse(execFileSync(process.execPath, [
        '--input-type=module', '-e',
        `import { evaluateSecurity } from './.agents/hooks/pre-tool-shell-guard.js'; console.log(JSON.stringify(evaluateSecurity({ tool: 'run_command', args: { CommandLine: 'git push --force origin main' } })));`
      ], { cwd: nestDir, encoding: 'utf-8' }).trim());
      assert.equal(shellVerdict.allowed, false, 'Strict rigidity from manifest must block git push --force without env vars');
      assert.equal(runGovernanceAudit(nestDir, { fast: true }).ok, true);

      // 3. Python RAG Pipeline (Headless, pytest, python semgrep)
      const ragDir = path.join(tmpRoot, 'python-rag');
      fs.mkdirSync(path.join(ragDir, '.git', 'hooks'), { recursive: true });
      fs.writeFileSync(path.join(ragDir, 'requirements.txt'), 'chromadb\nfastapi\n');
      fs.writeFileSync(path.join(ragDir, 'pipeline.py'), 'def run(): pass\n');
      fs.writeFileSync(path.join(ragDir, 'Dockerfile'), 'FROM python:3.12\n');

      const ragProf = detectProject(ragDir);
      assert.equal(ragProf.archetype, ARCHETYPES.DATA_PIPELINE_RAG);
      generateGovernanceArchitecture(ragDir, { ...ragProf, styling_strategy: 'HEADLESS_NO_UI' }, allocateFleet([], 'deepseek'), buildMcpPlan(ragProf.techStack, 'deepseek'));

      const ragManifest = JSON.parse(fs.readFileSync(path.join(ragDir, '.agents/governance.manifest.json'), 'utf-8'));
      assert.equal(ragManifest.verification.testCommand, 'pytest');
      assert.equal(fs.existsSync(path.join(ragDir, '.agents/roles/ux-design-enforcer.md')), false);
      assert.ok(fs.readFileSync(path.join(ragDir, '.semgrep.yml'), 'utf-8').includes('languages: [python]'));
      assert.equal(runGovernanceAudit(ragDir, { fast: true }).ok, true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
}
