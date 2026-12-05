import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectProject, ARCHETYPES } from '../src/detector.js';

/** @param {(name: string, fn: () => void) => void} runTest */
export function registerDetectorMonorepoTests(runTest) {
  runTest('Detector Monorepo & Confidence: Scans workspace units and respects manifest confirmed/deprecated overrides', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-mono-conf-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'apps/web'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'apps/api'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'apps/mobile'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'acme-mono', private: true }));
      fs.writeFileSync(path.join(tmpDir, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
      fs.writeFileSync(path.join(tmpDir, 'apps/web/package.json'), JSON.stringify({ name: '@acme/web', dependencies: { next: '^15.0.0', tailwindcss: '^4.0.0' } }));
      fs.writeFileSync(path.join(tmpDir, 'apps/web/next.config.mjs'), 'export default {};\n');
      fs.writeFileSync(path.join(tmpDir, 'apps/api/package.json'), JSON.stringify({ name: '@acme/api', dependencies: { '@nestjs/core': '^11.0.0' } }));
      fs.writeFileSync(path.join(tmpDir, 'apps/api/nest-cli.json'), '{}');
      fs.writeFileSync(path.join(tmpDir, 'apps/mobile/package.json'), JSON.stringify({ name: '@acme/mobile', dependencies: { expo: '^53.0.0' } }));
      fs.writeFileSync(path.join(tmpDir, 'apps/mobile/app.json'), JSON.stringify({ expo: { name: 'AcmeMobile' } }));

      const prof = detectProject(tmpDir);
      assert.equal(prof.archetype, ARCHETYPES.FULLSTACK_MONOREPO);
      assert.equal(prof.workspaces?.length, 3);
      assert.equal(prof.techStack?.hasNext, true);
      assert.equal(prof.techStack?.hasNest, true);
      assert.equal(prof.techStack?.hasExpo, true);

      const nextEntry = prof.techInventory?.find(t => t.id === 'next');
      assert.equal(nextEntry?.status, 'active');
      assert.ok(nextEntry?.scopes.includes('apps/web'));

      // Deprecated override in governance.manifest.json excludes tech from active techStack
      fs.mkdirSync(path.join(tmpDir, '.agents'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, '.agents/governance.manifest.json'), JSON.stringify({
        schemaVersion: '1.0',
        stack: { inventory: [{ id: 'tailwind', status: 'deprecated', confidence: 0, sources: ['user'], scopes: ['apps/web'] }] }
      }));
      const profWithDeprecated = detectProject(tmpDir);
      assert.equal(profWithDeprecated.techInventory?.find(t => t.id === 'tailwind')?.status, 'deprecated');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}
