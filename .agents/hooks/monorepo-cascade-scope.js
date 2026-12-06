#!/usr/bin/env node
/**
 * ==============================================================================
 * MONOREPO CASCADE IMPACT SCOPER (Workspace Dependency DAG)
 * ==============================================================================
 * Maps modified files to their dependent downstream packages using dynamic
 * package.json workspace dependency topology (with static heuristic fallback).
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { getHookLabel } from './theme-loader.js';
import { isDirectExecution } from './policy-loader.js';

const scopeLabel = () => getHookLabel('cascade');
const simLabel = () => getHookLabel('sim');

export const TOPOLOGY_RULES = [
  {
    sourceMatch: /^packages\/shared-types\//,
    affects: ['apps/web', 'apps/mobile', 'apps/api', 'apps/landing', 'apps/extension']
  },
  {
    sourceMatch: /^packages\/shared-utils\//,
    affects: ['apps/web', 'apps/mobile', 'apps/api']
  },
  {
    sourceMatch: /^packages\/ui-tokens\//,
    affects: ['apps/web', 'apps/mobile', 'apps/landing']
  },
  {
    sourceMatch: /^apps\/api\//,
    affects: ['apps/api']
  },
  {
    sourceMatch: /^apps\/mobile\//,
    affects: ['apps/mobile']
  },
  {
    sourceMatch: /^apps\/web\//,
    affects: ['apps/web']
  }
];

/**
 * @typedef {{
 *   dirToName: Map<string, string>,
 *   nameToDir: Map<string, string>,
 *   dependentsOf: Map<string, Set<string>>
 * }} WorkspaceTopology
 */

/**
 * Discovers monorepo package directories and builds a dependency DAG.
 * @param {string} [rootDir]
 * @returns {WorkspaceTopology|null}
 */
export function discoverWorkspaceTopology(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const candidateRoots = ['apps', 'packages', 'libs', 'services', 'modules'];
  /** @type {Array<{ relPath: string, fullPath: string, pkgJsonPath: string }>} */
  const pkgDirs = [];

  for (const cand of candidateRoots) {
    const parent = path.join(root, cand);
    if (fs.existsSync(parent) && fs.statSync(parent).isDirectory()) {
      const children = fs.readdirSync(parent);
      for (const child of children) {
        const fullChild = path.join(parent, child);
        const pkgJson = path.join(fullChild, 'package.json');
        if (fs.existsSync(pkgJson)) {
          pkgDirs.push({
            relPath: path.posix.join(cand, child),
            fullPath: fullChild,
            pkgJsonPath: pkgJson
          });
        }
      }
    }
  }

  if (pkgDirs.length === 0) {
    return null;
  }

  /** @type {Map<string, string>} */
  const dirToName = new Map();
  /** @type {Map<string, string>} */
  const nameToDir = new Map();
  /** @type {Map<string, string[]>} */
  const pkgDeps = new Map();

  for (const item of pkgDirs) {
    try {
      const data = JSON.parse(fs.readFileSync(item.pkgJsonPath, 'utf-8'));
      const pkgName = data.name || path.basename(item.relPath);
      dirToName.set(item.relPath, pkgName);
      nameToDir.set(pkgName, item.relPath);

      const allDeps = {
        ...(data.dependencies || {}),
        ...(data.devDependencies || {}),
        ...(data.peerDependencies || {})
      };
      pkgDeps.set(pkgName, Object.keys(allDeps));
    } catch { /* fallback: unreadable workspace package.json skipped */ }
  }

  /** @type {Map<string, Set<string>>} */
  const dependentsOf = new Map();
  for (const [pkgName, deps] of pkgDeps.entries()) {
    for (const dep of deps) {
      if (nameToDir.has(dep)) {
        let set = dependentsOf.get(dep);
        if (!set) {
          set = new Set();
          dependentsOf.set(dep, set);
        }
        set.add(pkgName);
      }
    }
  }

  return { dirToName, nameToDir, dependentsOf };
}

/** @param {string} normalized @param {NonNullable<ReturnType<typeof discoverWorkspaceTopology>>} topology */
function findMatchingPackage(normalized, topology) {
  for (const [relDir, pkgName] of topology.dirToName.entries()) {
    if (normalized === relDir || normalized.startsWith(relDir + '/')) {
      return { relDir, pkgName };
    }
  }
  return null;
}

/** @param {string} startPkg @param {NonNullable<ReturnType<typeof discoverWorkspaceTopology>>} topology @param {Set<string>} affected */
function collectTransitiveDependents(startPkg, topology, affected) {
  const queue = [startPkg];
  const visited = new Set([startPkg]);
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    for (const depName of topology.dependentsOf.get(current) || []) {
      if (visited.has(depName)) continue;
      visited.add(depName);
      const depDir = topology.nameToDir.get(depName);
      if (depDir) affected.add(depDir);
      queue.push(depName);
    }
  }
}

/**
 * Calculates downstream affected projects based on changed file paths.
 * @param {string[]} [changedFiles]
 * @param {string} [rootDir]
 * @returns {string[]} List of affected packages/apps
 */
export function calculateAffectedNodes(changedFiles = [], rootDir = process.cwd()) {
  /** @type {Set<string>} */
  const affected = new Set();
  const topology = discoverWorkspaceTopology(rootDir);

  if (topology && topology.dirToName.size > 0) {
    for (const file of changedFiles) {
      const normalized = file.replace(/^\.\//, '').replace(/\\/g, '/');
      const matched = findMatchingPackage(normalized, topology);
      if (!matched) continue;
      affected.add(matched.relDir);
      collectTransitiveDependents(matched.pkgName, topology, affected);
    }
  }

  if (affected.size > 0) return Array.from(affected);

  for (const file of changedFiles) {
    const normalized = file.replace(/^\.\//, '').replace(/\\/g, '/');
    for (const rule of TOPOLOGY_RULES) {
      if (!rule.sourceMatch.test(normalized)) continue;
      for (const target of rule.affects) affected.add(target);
    }
  }

  return Array.from(affected);
}

if (isDirectExecution(import.meta.url)) {
  if (process.argv.includes('--test')) {
    console.log(`${simLabel()} ${scopeLabel()}: Running monorepo cascade scope self-test...`);

    const sampleChanges = [
      'packages/shared-types/src/workday.ts',
      'apps/mobile/src/screens/PunchScreen.tsx'
    ];

    const affected = calculateAffectedNodes(sampleChanges);

    console.log('Inputs:', sampleChanges);
    console.log('Affected nodes calculated:', affected);

    if (affected.includes('apps/web') && affected.includes('apps/api') && affected.includes('apps/mobile')) {
      console.log(`${scopeLabel()}: Self-test PASSED.`);
      process.exit(0);
    } else {
      console.error('FAILED to map cascade impact.');
      process.exit(1);
    }
  }
}
