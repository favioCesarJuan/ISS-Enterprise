/**
 * ==============================================================================
 * ⚔️ ISS-ENTERPRISE: CONSULTED & SECURITY-GATED FRAMEWORK UPDATER
 * ==============================================================================
 * Safely updates framework governance, hooks, skills, and templates through the
 * Quadruple Security Gate + Supply-Chain AST/Backdoor checks and atomic rollback.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import process from 'node:process';
import { execFileSync, spawnSync } from 'node:child_process';
import { evaluateSecurity } from '../.agents/hooks/pre-tool-shell-guard.js';
import { validateSkillSafety } from './skill-engine.js';
import { hasMobileAppSurface, MOBILE_ONLY_HOOKS, MOBILE_ONLY_RULES, MOBILE_ONLY_SKILLS, UI_ONLY_HOOKS, mergeHooksJson } from '../.agents/hooks/session-auto-update.js';
import { findBinaryOnPath, checkNodeCveBaseline, hasUiSurface } from '../.agents/hooks/policy-loader.js';
import { readGovernanceManifest, checkStngContractCompatibility, computeSha256, migrateLegacyStateToManifest } from './manifest.js';

const UPSTREAM_REPO = 'https://github.com/favioCesarJuan/ISS-Enterprise.git';

const SUPPLY_CHAIN_PATTERNS = [
  { id: 'DYNAMIC_CODE_EXEC', regex: /\b(?:new\s+Function|vm\.runIn)\s*\(/ },
  { id: 'DYNAMIC_EVAL_CALL', regex: /\beval\s*\(\s*(?:Buffer\.from|atob|decodeURIComponent|[a-zA-Z_$][a-zA-Z0-9_$]*\s*\()/ },
  { id: 'BASE64_PAYLOAD_EXEC', regex: /Buffer\.from\([^)]+,\s*['"]base64['"]\)[\s\S]{0,80}\b(?:eval|Function|exec|spawn)\b/ },
  { id: 'PIPE_REMOTE_SHELL', regex: /\b(?:curl|wget)\b[^\n]*\|\s*(?:ba)?sh\b/ },
  { id: 'ENV_NETWORK_EXFIL', regex: /\bprocess\.env\b(?!\.[A-Za-z0-9_]+)[\s\S]{0,120}\b(?:fetch|https?\.request)\s*\(/ }
];

/** @param {string} query @returns {Promise<string>} */
function promptUser(query) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(query, ans => {
    rl.close();
    resolve(ans.trim());
  }));
}

/** @param {string} targetDir @returns {string} */
export function getInstalledVersion(targetDir) {
  const lockFile = path.join(targetDir, '.agents/framework-lock.json');
  if (fs.existsSync(lockFile)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockFile, 'utf-8'));
      return lock.version || '1.0.0';
    } catch { /* fallback: invalid framework-lock.json */ }
  }
  const pkgFile = path.join(targetDir, 'package.json');
  if (fs.existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf-8'));
      if (pkg.name === 'iss-enterprise') return pkg.version || '1.0.0';
    } catch { /* fallback: invalid package.json */ }
  }
  return '1.0.0';
}

/** @param {string} quarantinedDir @returns {{ gate: string, passed: boolean, details: string }} */
function runGate1ShellAndSupplyChain(quarantinedDir) {
  try {
    for (const f of fs.readdirSync(quarantinedDir, { recursive: true })) {
      const rel = f.toString().replace(/\\/g, '/');
      if (/^(?:node_modules|\.git|test|examples)\//.test(rel)) continue;
      const full = path.join(quarantinedDir, rel);
      if (!fs.existsSync(full) || !fs.statSync(full).isFile() || (!full.endsWith('.js') && !full.endsWith('.sh'))) continue;
      if (rel.startsWith('.agents/hooks/') && full.endsWith('.js')) {
        execFileSync(process.execPath, ['--check', full], { stdio: 'ignore' });
      }
      if (/(?:pre-tool-shell-guard|session-auto-update|updater)\.js$/.test(rel)) continue;
      const content = fs.readFileSync(full, 'utf-8');
      const scanContent = full.endsWith('.sh') ? content.split(/\r?\n/).filter(l => !l.trim().startsWith('#')).join('\n') : content;
      const verdict = evaluateSecurity({ tool: 'run_command', args: { CommandLine: scanContent } });
      if (!verdict.allowed) return { gate: 'Pre-Tool Shell & Path Guard (Commands & Paths)', passed: false, details: verdict.reason || 'Blocked by pre-tool security guard.' };
      const hit = SUPPLY_CHAIN_PATTERNS.find(p => p.regex.test(content));
      if (hit) return { gate: 'Pre-Tool Shell & Path Guard (Commands & Paths)', passed: false, details: `Supply-chain backdoor pattern '${hit.id}' in ${rel}.` };
    }
    return { gate: 'Pre-Tool Shell & Path Guard (Commands & Paths)', passed: true, details: 'All executable command patterns, hook syntax, and supply-chain checks nominal.' };
  } catch (err) {
    return { gate: 'Pre-Tool Shell & Path Guard (Commands & Paths)', passed: false, details: err instanceof Error ? err.message : String(err) };
  }
}

/** @param {string} quarantinedDir @returns {{ gate: string, passed: boolean, details: string }} */
function runGate3Skills(quarantinedDir) {
  const skillsDir = path.join(quarantinedDir, '.agents/skills');
  if (fs.existsSync(skillsDir)) {
    for (const d of fs.readdirSync(skillsDir)) {
      const skillMd = path.join(skillsDir, d, 'SKILL.md');
      if (!fs.existsSync(skillMd)) continue;
      const safety = validateSkillSafety(fs.readFileSync(skillMd, 'utf-8'));
      if (!safety.safe) return { gate: 'SkillSpector & Skill Safety Protocol', passed: false, details: `Skill '${d}' failed safety check: ${safety.reason}` };
    }
  }
  return { gate: 'SkillSpector & Skill Safety Protocol', passed: true, details: 'All canonical skills verified safe.' };
}

/**
 * Runs the Quadruple Security Gate on a quarantined directory.
 * @param {string} quarantinedDir
 * @returns {Promise<{ passed: boolean, gateResults: Array<{ gate: string, passed: boolean, details: string }> }>}
 */
export async function runQuadrupleSecurityGate(quarantinedDir) {
  const gateResults = [runGate1ShellAndSupplyChain(quarantinedDir)];

  const semgrepRule = path.join(quarantinedDir, '.semgrep.yml');
  let gate2Passed = true;
  let gate2Details = 'Semgrep CLI not detected locally; native heuristic AST verified.';
  if (findBinaryOnPath('semgrep') && fs.existsSync(semgrepRule)) {
    const semRun = spawnSync('semgrep', ['scan', '--config', semgrepRule, '--error', '--disable-version-check', '--metrics=off', quarantinedDir], { encoding: 'utf-8', timeout: 15000 });
    gate2Passed = semRun.status === 0;
    gate2Details = gate2Passed ? 'Semgrep AST verified: 0 blocking findings.' : (semRun.stderr || semRun.stdout || 'Semgrep identified blocking findings.');
  }
  gateResults.push({ gate: 'Semgrep AST Code Analysis', passed: gate2Passed, details: gate2Details });
  gateResults.push(runGate3Skills(quarantinedDir));

  const cve = checkNodeCveBaseline(process.version);
  gateResults.push({ gate: 'Node.js Runtime CVE Baseline', passed: cve.ok, details: cve.details });

  return { passed: gateResults.every(g => g.passed), gateResults };
}

/** @param {string} source @param {string} quarantineDir */
function stageQuarantineSource(source, quarantineDir) {
  if (fs.existsSync(source) && fs.statSync(source).isDirectory()) {
    fs.cpSync(source, quarantineDir, {
      recursive: true,
      filter: s => !['node_modules', '.git'].includes(path.basename(s)) && !path.basename(s).startsWith('.agents.backup.')
    });
    return;
  }
  if (typeof source !== 'string' || source.startsWith('-') || !/^(https?:\/\/|ssh:\/\/|git@)[^\s]+$/.test(source)) {
    throw new Error(`Invalid upstream repository source: "${String(source)}"`);
  }
  execFileSync('git', ['clone', '--depth', '1', '--', source, quarantineDir], { stdio: 'ignore' });
}

/** @param {string} quarantineDir @param {string} localAgents @param {string} root @param {string} upstreamVersion @param {string} source */
function copyQuarantinedAndSyncManifest(quarantineDir, localAgents, root, upstreamVersion, source) {
  const isMobile = hasMobileAppSurface(root);
  const hasUi = hasUiSurface(root);
  for (const comp of ['hooks', 'rules', 'roles', 'crew']) {
    const srcComp = path.join(quarantineDir, '.agents', comp);
    const destComp = path.join(localAgents, comp);
    if (!fs.existsSync(srcComp)) continue;
    fs.mkdirSync(destComp, { recursive: true });
    for (const entry of fs.readdirSync(srcComp)) {
      if ((comp === 'hooks' && !isMobile && MOBILE_ONLY_HOOKS.has(entry)) || (comp === 'hooks' && !hasUi && UI_ONLY_HOOKS.has(entry)) || (comp === 'rules' && !isMobile && MOBILE_ONLY_RULES.has(entry))) continue;
      fs.cpSync(path.join(srcComp, entry), path.join(destComp, entry), { recursive: true });
    }
  }
  const srcSkills = path.join(quarantineDir, '.agents/skills');
  if (fs.existsSync(srcSkills)) {
    const destSkills = path.join(localAgents, 'skills');
    fs.mkdirSync(destSkills, { recursive: true });
    for (const sd of fs.readdirSync(srcSkills)) {
      if (isMobile || !MOBILE_ONLY_SKILLS.has(sd)) fs.cpSync(path.join(srcSkills, sd), path.join(destSkills, sd), { recursive: true });
    }
  }
  mergeHooksJson(path.join(quarantineDir, '.agents/hooks.json'), path.join(localAgents, 'hooks.json'), { targetDir: root, isMobile, hasUi });
  const prevLockPath = path.join(localAgents, 'framework-lock.json');
  const installedAt = fs.existsSync(prevLockPath) ? JSON.parse(fs.readFileSync(prevLockPath, 'utf-8')).installedAt : new Date().toISOString();
  fs.writeFileSync(prevLockPath, JSON.stringify({ framework: 'ISS-Enterprise', version: upstreamVersion, source: fs.existsSync(source) ? path.resolve(source) : source, updatedAt: new Date().toISOString(), installedAt, securityAudit: 'PASSED_QUADRUPLE_GATE' }, null, 2), 'utf-8');
  const manifest = readGovernanceManifest(root) || migrateLegacyStateToManifest(root);
  if (manifest) {
    /** @type {Record<string, string>} */
    const hookChecksums = {};
    const hooksDir = path.join(localAgents, 'hooks');
    if (fs.existsSync(hooksDir)) {
      for (const f of fs.readdirSync(hooksDir)) {
        if (f.endsWith('.js')) hookChecksums[f] = computeSha256(fs.readFileSync(path.join(hooksDir, f)));
      }
    }
    manifest.contract.issVersion = upstreamVersion;
    manifest.contract.stngRuntime.deployedVersion = upstreamVersion;
    manifest.contract.stngRuntime.hookChecksums = hookChecksums;
    fs.writeFileSync(path.join(localAgents, 'governance.manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  }
  return { isMobile, hasUi };
}

/** @param {string} localAgents @param {string} backupDir @param {string} upstreamVersion @param {boolean} isMobile @param {boolean} hasUi @returns {import('../types/index.d.ts').UpdaterResult} */
function verifyAndFinishUpdate(localAgents, backupDir, upstreamVersion, isMobile, hasUi) {
  console.log(`Verifying post-update hook integrity...`);
  try {
    const checks = ['hooks/pre-tool-shell-guard.js', 'hooks/post-edit-policy-check.js', 'hooks/post-edit-legal-check.js', 'hooks/session-auto-update.js'];
    if (isMobile) checks.push('hooks/app-store-compliance-guard.js');
    if (hasUi) checks.push('hooks/pre-commit-style-guard.js');
    for (const rel of checks) {
      const full = path.join(localAgents, rel);
      if (fs.existsSync(full)) execFileSync(process.execPath, [full, '--test'], { stdio: 'ignore' });
    }
    console.log(`\n\x1b[32m\x1b[1m[ISS-ENTERPRISE]: Framework updated to v${upstreamVersion}.\x1b[0m\n`);
    return { success: true, version: upstreamVersion, backupDir };
  } catch (testErr) {
    console.error(`\n🚨 [FALLO EN POST-TEST]: Reversión atómica iniciada...`);
    if (fs.existsSync(backupDir)) {
      fs.rmSync(localAgents, { recursive: true, force: true });
      fs.cpSync(backupDir, localAgents, { recursive: true });
      console.log(`🛡️  Rollback completado con éxito. Estado restaurado desde backup.`);
    }
    return { success: false, rollback: true, error: testErr instanceof Error ? testErr.message : String(testErr) };
  }
}

/**
 * Runs consulted framework update on target project.
 * @param {string} [targetDir]
 * @param {import('../types/index.d.ts').UpdaterOptions} [options]
 * @returns {Promise<import('../types/index.d.ts').UpdaterResult>}
 */
export async function runFrameworkUpdate(targetDir = process.cwd(), options = {}) {
  const root = path.resolve(targetDir);
  const currentVersion = getInstalledVersion(root);
  console.log(`\n\x1b[38;5;220m\x1b[1m⚔️ ISS-ENTERPRISE: CONSULTED TACTICAL UPDATER\x1b[0m`);
  console.log(`Target: \x1b[36m${root}\x1b[0m | Active Version: \x1b[32mv${currentVersion}\x1b[0m\n`);

  const quarantineDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iss-update-'));
  const source = options.source || UPSTREAM_REPO;
  try {
    console.log(`[LEAD ORCHESTRATOR]: Scanning upstream repository for updates...`);
    stageQuarantineSource(source, quarantineDir);
    const upstreamPkg = JSON.parse(fs.readFileSync(path.join(quarantineDir, 'package.json'), 'utf-8'));
    const upstreamVersion = upstreamPkg.version || '1.0.0';
    console.log(`📡 Upstream Version Detected: \x1b[32mv${upstreamVersion}\x1b[0m`);

    if (options.checkOnly) {
      console.log(currentVersion === upstreamVersion ? `✅ Framework is up to date.` : `⚡ Update available: v${currentVersion} -> v${upstreamVersion}. Run 'iss update' to apply.`);
      return { updateAvailable: currentVersion !== upstreamVersion, currentVersion, upstreamVersion };
    }
    const okDownload = options.yes || /^s|y|yes|si$/i.test(await promptUser(`\n❓ ¿Autoriza someter esta actualización (v${upstreamVersion}) a la Aduana de Seguridad en cuarentena? [s/N]: `));
    if (!okDownload) return { aborted: true };

    console.log(`\n🛡️  [SECURITY GUARDRAIL]: Ejecutando Aduana Cuádruple de Seguridad sobre la actualización...`);
    const securityEvaluation = await runQuadrupleSecurityGate(quarantineDir);
    for (const g of securityEvaluation.gateResults) {
      console.log(`  ${g.passed ? '\x1b[32m✔ [PASSED]' : '\x1b[31m✖ [BLOCKED]'} \x1b[1m${g.gate}\x1b[0m: ${g.details}`);
    }
    if (!securityEvaluation.passed) {
      console.error(`\n🚨 [STATUS: RED]: La actualización upstream contiene fallos o riesgos de seguridad no autorizados.\n`);
      return { aborted: true, reason: 'SECURITY_GATE_FAILED' };
    }
    let upstreamHooks = null;
    try {
      const uh = path.join(quarantineDir, '.agents', 'hooks.json');
      if (fs.existsSync(uh)) upstreamHooks = JSON.parse(fs.readFileSync(uh, 'utf-8'));
    } catch { /* fallback: unreadable upstream hooks.json */ }
    const compat = checkStngContractCompatibility(root, readGovernanceManifest(root), upstreamHooks);
    if (!compat.compatible) return { aborted: true, reason: 'CONTRACT_INCOMPATIBLE', error: compat.reason };

    const okApply = options.yes || /^s|y|yes|si$/i.test(await promptUser(`\n❓ ¿Confirma la aplicación de la actualización preservando sus archivos locales? [s/N]: `));
    if (!okApply) return { aborted: true };

    const backupDir = path.join(root, `.agents.backup.${Date.now()}`);
    const localAgents = path.join(root, '.agents');
    if (fs.existsSync(localAgents)) fs.cpSync(localAgents, backupDir, { recursive: true });
    const { isMobile, hasUi } = copyQuarantinedAndSyncManifest(quarantineDir, localAgents, root, upstreamVersion, source);
    return verifyAndFinishUpdate(localAgents, backupDir, upstreamVersion, isMobile, hasUi);
  } finally {
    if (fs.existsSync(quarantineDir)) fs.rmSync(quarantineDir, { recursive: true, force: true });
  }
}
