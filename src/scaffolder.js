/**
 * ==============================================================================
 * 🏗️ ISS-ENTERPRISE: GREENFIELD SCAFFOLDER ENGINE
 * ==============================================================================
 * Builds physical project directory layouts and initial manifests from scratch
 * for new projects (Monorepos, Atomic Design, APIs, RAG Data Pipelines, Astro, Go, Rust).
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { findBinaryOnPath } from '../.agents/hooks/policy-loader.js';

export const OFFICIAL_CLI_ADAPTERS = {
  rust: { bin: 'cargo', args: (/** @type {string} */ dir) => ['init', dir] },
  go: { bin: 'go', args: (/** @type {string} */ _dir, /** @type {string} */ slug) => ['mod', 'init', slug] },
  astro: { bin: 'npm', args: (/** @type {string} */ dir) => ['create', 'astro@latest', dir, '--', '--yes'] },
  nestjs: { bin: 'npx', args: (/** @type {string} */ dir) => ['-y', '@nestjs/cli', 'new', path.basename(dir), '--skip-install'] },
  expo: { bin: 'npx', args: (/** @type {string} */ dir) => ['-y', 'create-expo-app@latest', dir, '--yes'] }
};

/**
 * Scaffolds project directories and starter files based on chosen architecture.
 * @param {string} targetDir
 * @param {import('../types/index.d.ts').ScaffoldOptions} [choices] User choices from advisor
 * @returns {string[]} List of created directories and files
 */
export function scaffoldGreenfieldProject(targetDir, choices = {}) {
  const root = path.resolve(targetDir);
  /** @type {string[]} */
  const created = [];

  /** @param {string} sub */
  const mkdir = (sub) => {
    const full = path.join(root, sub);
    if (!fs.existsSync(full)) {
      fs.mkdirSync(full, { recursive: true });
      created.push(sub + '/');
    }
  };

  /** @param {string} sub @param {string} content */
  const writeFile = (sub, content) => {
    const full = path.join(root, sub);
    const parent = path.dirname(full);
    if (!fs.existsSync(parent)) {
      fs.mkdirSync(parent, { recursive: true });
    }
    fs.writeFileSync(full, content.trim() + '\n', 'utf-8');
    created.push(sub);
  };

  const purpose = choices.project_purpose || choices.purpose || choices.archetype || 'SAAS_MONOREPO';
  const distribution = choices.file_distribution || choices.distribution || '';
  const projectName = choices.projectName || path.basename(root);
  const rawSlug = projectName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  let start = 0;
  let end = rawSlug.length;
  while (start < end && rawSlug[start] === '-') start++;
  while (end > start && rawSlug[end - 1] === '-') end--;
  const safeSlug = rawSlug.slice(start, end) || 'app';

  if (choices.useOfficialCli) {
    const adapterKey = /\brust\b|cargo/i.test(purpose) ? 'rust'
      : /\bgo\b|golang/i.test(purpose) ? 'go'
        : /astro/i.test(purpose) ? 'astro'
          : /nest/i.test(purpose) ? 'nestjs'
            : /expo|react-native/i.test(purpose) ? 'expo' : null;
    const adapter = adapterKey ? OFFICIAL_CLI_ADAPTERS[adapterKey] : null;
    if (adapter && findBinaryOnPath(adapter.bin)) {
      try {
        fs.mkdirSync(root, { recursive: true });
        execFileSync(adapter.bin, adapter.args(root, safeSlug), {
          cwd: adapterKey === 'go' ? root : path.dirname(root),
          stdio: 'inherit',
          timeout: 60000
        });
        created.push(`${adapterKey}-official-cli-scaffold/`);
        return created;
      } catch { /* fallback: official CLI failed or offline; proceed with deterministic offline template */ }
    }
  }

  // 1. Standard Gitignore
  writeFile('.gitignore', `# Node, Python, Go & Rust
node_modules/
__pycache__/
*.pyc
target/
bin/
.env
.env.local
dist/
build/
.DS_Store
*.log

# Agent Runtime & Private Local Themes
.agents/.env
.agents/theme.local.json
.agent-theme.local.json
.agents/audit_log.json
.agents/audit_log.md
.agents/.circuit_state.json
.agents/.update_check_state.json
`);

  // 2. Topology Scaffolding
  if (/monorepo/i.test(purpose) || /monorepo/i.test(distribution)) {
    mkdir('apps/web/src');
    mkdir('apps/api/src');
    mkdir('packages/shared-types/src');
    mkdir('packages/shared-utils/src');

    writeFile('package.json', JSON.stringify({
      name: projectName,
      version: '1.0.0',
      private: true,
      workspaces: ['apps/*', 'packages/*'],
      packageManager: 'pnpm@9.0.0',
      scripts: {
        build: 'turbo run build',
        dev: 'turbo run dev',
        test: 'turbo run test'
      }
    }, null, 2));

    writeFile('pnpm-workspace.yaml', `packages:\n  - 'apps/*'\n  - 'packages/*'\n`);

    writeFile('packages/shared-types/src/index.ts', `export interface VitalEntity {\n  id: string;\n  createdAt: string;\n}\n`);
    writeFile('apps/api/src/main.ts', `console.log('API Service online for ${projectName}');\n`);
    writeFile('apps/web/src/index.tsx', `export const App = () => <h1>Welcome to ${projectName}</h1>;\n`);

  } else if (/atomic/i.test(distribution) || /atomic/i.test(purpose) || /astro|ssg|portal|content/i.test(purpose)) {
    // Atomic Design UI Structure (atoms, molecules, organisms, layouts, pages)
    mkdir('src/components/atoms');
    mkdir('src/components/molecules');
    mkdir('src/components/organisms');
    mkdir('src/components/templates');
    mkdir('src/layouts');
    mkdir('src/pages');
    mkdir('src/styles');
    mkdir('src/utils');
    mkdir('src/types');
    mkdir('public');

    writeFile('package.json', JSON.stringify({
      name: projectName,
      version: '1.0.0',
      type: 'module',
      scripts: {
        dev: 'astro dev',
        build: 'astro build',
        preview: 'astro preview'
      },
      dependencies: {
        astro: '^4.0.0'
      }
    }, null, 2));

    writeFile('astro.config.mjs', `import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n`);
    writeFile('src/pages/index.astro', `---\nimport MainLayout from '../layouts/MainLayout.astro';\nimport Heading from '../components/atoms/Heading.astro';\n---\n<MainLayout title="${projectName}">\n  <Heading text="🚀 ${projectName} Online with Atomic Design" />\n</MainLayout>\n`);
    writeFile('src/layouts/MainLayout.astro', `---\nconst { title } = Astro.props;\n---\n<html lang="es">\n  <head><title>{title}</title></head>\n  <body><slot /></body>\n</html>\n`);
    writeFile('src/components/atoms/Heading.astro', `---\nconst { text } = Astro.props;\n---\n<h1>{text}</h1>\n`);
    writeFile('src/styles/global.css', `/* Global Styles & Design Tokens */\n:root {\n  --color-brand-primary: #1e3a8a;\n}\n`);

  } else if (/\bgo\b|golang/i.test(purpose)) {
    mkdir('cmd/server');
    mkdir('internal/core');
    mkdir('internal/adapters');
    mkdir('tests');

    writeFile('go.mod', `module ${safeSlug}\n\ngo 1.23\n`);
    writeFile('cmd/server/main.go', `package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("${projectName} Go service online.")\n}\n`);

  } else if (/\brust\b|cargo/i.test(purpose)) {
    mkdir('src/core');
    mkdir('src/adapters');
    mkdir('tests');

    writeFile('Cargo.toml', `[package]\nname = "${safeSlug}"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n`);
    writeFile('src/main.rs', `fn main() {\n    println!("${projectName} Rust service online.");\n}\n`);

  } else if (/fastapi|django|flask|python.*api|python.*backend/i.test(purpose)) {
    mkdir('app/api');
    mkdir('app/core');
    mkdir('app/services');
    mkdir('tests');

    writeFile('pyproject.toml', `[project]
name = "${safeSlug}"
version = "0.1.0"
description = "Python Backend API"
dependencies = [
    "fastapi>=0.115.0",
    "uvicorn>=0.30.0"
]
`);
    writeFile('app/main.py', `def create_app():
    return {"service": "${projectName}", "status": "ok"}
`);

  } else if (/data|rag|pipeline/i.test(purpose) || /data|vault/i.test(distribution)) {
    mkdir('ingest');
    mkdir('processing');
    mkdir('storage');
    mkdir('models');
    mkdir('vault');
    mkdir('tests');

    writeFile('pyproject.toml', `[project]
name = "${projectName}"
version = "0.1.0"
description = "Tactical Data Engineering & RAG Pipeline"
dependencies = [
    "pydantic>=2.0.0",
    "numpy>=1.24.0"
]
`);

    writeFile('main.py', `"""
🛰️ ISS-Enterprise: Tactical Data & RAG Pipeline Entrypoint
"""
def main():
    print("🛰️ Ingestion & RAG engine online. All systems nominal.")

if __name__ == "__main__":
    main()
`);

    writeFile('ingest/pipeline.py', `def run_ingest():\n    print("Ingesting tactical data stream...")\n`);

  } else {
    // Modular Hexagonal Backend API
    mkdir('src/domain');
    mkdir('src/application');
    mkdir('src/infrastructure');
    mkdir('src/adapters');
    mkdir('tests');

    writeFile('package.json', JSON.stringify({
      name: projectName,
      version: '1.0.0',
      type: 'module',
      scripts: {
        test: 'vitest run',
        build: 'tsc'
      }
    }, null, 2));

    writeFile('src/domain/entity.ts', `export class DomainEntity {\n  constructor(public readonly id: string) {}\n}\n`);
    writeFile('src/index.ts', `console.log("Enterprise Core online.");\n`);
  }

  return created;
}

export const scaffoldGreenfield = scaffoldGreenfieldProject;
