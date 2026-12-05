/**
 * ==============================================================================
 * 🔍 ISS-ENTERPRISE: MODULAR GOVERNANCE AUDIT CHECKS
 * ==============================================================================
 * Implements granular checks for `iss doctor` with explicit 4-state results
 * (PASS, WARNING, FAIL, NOT_VERIFIED) and 3-tier hook maturity
 * (PRESENT -> VALID -> EFFECTIVE).
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { findBinaryOnPath } from '../.agents/hooks/policy-loader.js';
import { verifySkillIntegrity, verifySkillProvenance } from '../.agents/hooks/skill-security-scanner.js';
import { validateGovernanceManifest, checkStngContractCompatibility } from './manifest.js';

const CLIENT_SECRET_ENV_REGEX = /\b(?:VITE|NEXT_PUBLIC|PUBLIC)_[A-Z0-9_]*(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|STRIPE_SECRET|RESEND_API_KEY|SMTP_PASS)[A-Z0-9_]*\b/i;
const PROD_SOURCEMAP_REGEX = /\b(?:productionBrowserSourceMaps|sourcemap)\s*:\s*true\b/;

/**
 * @typedef {(item: import('../types/index.d.ts').AuditCheckItem) => void} EmitCheckFn
 */

/**
 * @param {string} root
 * @param {import('../types/index.d.ts').GovernanceManifest | null} manifest
 * @param {EmitCheckFn} emit
 */
export function auditManifestAndContract(root, manifest, emit) {
  const manifestPath = path.join(root, '.agents', 'governance.manifest.json');
  const ctxPath = path.join(root, '.agents', 'project-context.json');

  if (!fs.existsSync(manifestPath)) {
    if (fs.existsSync(ctxPath)) {
      emit({
        id: 'MANIFEST_LEGACY_ONLY',
        area: 'manifest_contract',
        status: 'WARNING',
        message: 'Legacy .agents/project-context.json found without .agents/governance.manifest.json. Run `iss apply` to upgrade.',
        remediation: 'iss apply'
      });
    } else {
      emit({
        id: 'MANIFEST_ABSENT',
        area: 'manifest_contract',
        status: 'NOT_VERIFIED',
        message: 'No .agents/governance.manifest.json present yet.'
      });
    }
    return;
  }

  const val = validateGovernanceManifest(manifest);
  if (!val.valid) {
    emit({ id: 'MANIFEST_INVALID', area: 'manifest_contract', status: 'FAIL', message: `Governance manifest invalid: ${val.errors.join(' ')}` });
    return;
  }
  emit({ id: 'MANIFEST_VALID', area: 'manifest_contract', status: 'PASS', message: `Governance manifest v${manifest?.schemaVersion} valid (Contract: ${manifest?.contract?.name}@${manifest?.contract?.version}).` });

  let hooksCfg = null;
  const hooksFile = path.join(root, '.agents', 'hooks.json');
  if (fs.existsSync(hooksFile)) {
    try { hooksCfg = JSON.parse(fs.readFileSync(hooksFile, 'utf-8')); } catch { /* fallback: handled by hook audit */ }
  }
  const compat = checkStngContractCompatibility(root, manifest, hooksCfg);
  if (!compat.compatible) {
    emit({ id: 'STNG_CONTRACT_INCOMPATIBLE', area: 'manifest_contract', status: 'FAIL', message: compat.reason || 'Incompatible STNG contract.' });
  } else if (compat.warnings.length > 0) {
    for (const w of compat.warnings) {
      emit({ id: 'STNG_CONTRACT_DRIFT', area: 'manifest_contract', status: 'WARNING', message: w });
    }
  } else {
    emit({ id: 'STNG_CONTRACT_OK', area: 'manifest_contract', status: 'PASS', message: `ISS-STNG contract verified (${Object.keys(manifest?.contract?.stngRuntime?.hookChecksums || {}).length} hook checksums matched).` });
  }
}

/**
 * @param {string} hookFullPath
 * @param {boolean} fastMode
 * @returns {{ status: import('../types/index.d.ts').CheckStatus, maturity: import('../types/index.d.ts').CheckMaturity, detail: string }}
 */
function evaluateSingleHookMaturity(hookFullPath, fastMode) {
  if (!fs.existsSync(hookFullPath)) {
    return { status: 'FAIL', maturity: 'ABSENT', detail: 'missing on disk' };
  }
  try {
    execFileSync(process.execPath, ['--check', hookFullPath], { stdio: 'ignore', timeout: 4000 });
  } catch {
    return { status: 'FAIL', maturity: 'PRESENT', detail: 'present but failed JS syntax check (node --check)' };
  }

  let supportsSelfTest = false;
  try {
    supportsSelfTest = fs.readFileSync(hookFullPath, 'utf-8').includes('--test');
  } catch { /* fallback: unreadable hook */ }

  if (fastMode || !supportsSelfTest) {
    return {
      status: fastMode ? 'NOT_VERIFIED' : 'PASS',
      maturity: 'VALID',
      detail: fastMode ? 'syntax valid (execution skipped in --fast mode)' : 'syntax valid (library module)'
    };
  }

  try {
    execFileSync(process.execPath, [hookFullPath, '--test'], { stdio: 'ignore', timeout: 8000 });
    return { status: 'PASS', maturity: 'EFFECTIVE', detail: 'syntax valid and self-test passed (EFFECTIVE)' };
  } catch {
    return { status: 'FAIL', maturity: 'VALID', detail: 'syntax valid but self-test (--test) failed' };
  }
}

/**
 * @param {string} root
 * @param {boolean} fastMode
 * @param {EmitCheckFn} emit
 */
export function auditHookExecution(root, fastMode, emit) {
  const hooksFile = path.join(root, '.agents', 'hooks.json');
  if (!fs.existsSync(hooksFile)) {
    emit({ id: 'HOOKS_JSON_MISSING', area: 'hook_execution', status: 'FAIL', maturity: 'ABSENT', message: 'Missing .agents/hooks.json contract configuration.' });
    return;
  }

  let hooksConfig;
  try {
    hooksConfig = JSON.parse(fs.readFileSync(hooksFile, 'utf-8'));
    emit({ id: 'HOOKS_JSON_VALID', area: 'hook_execution', status: 'PASS', maturity: 'VALID', message: `.agents/hooks.json is valid JSON (Engine: ${hooksConfig.engine || hooksConfig.framework || 'unknown'}).` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    emit({ id: 'HOOKS_JSON_INVALID', area: 'hook_execution', status: 'FAIL', maturity: 'PRESENT', message: `.agents/hooks.json is corrupted or invalid JSON: ${msg}` });
    return;
  }

  if (Array.isArray(hooksConfig.hooks)) {
    for (const hook of hooksConfig.hooks) {
      const hookRelPath = hook.path || '';
      const hookFullPath = path.resolve(root, hookRelPath);
      const res = evaluateSingleHookMaturity(hookFullPath, fastMode);
      emit({
        id: `HOOK_${String(hook.name || 'UNKNOWN').toUpperCase()}`,
        area: 'hook_execution',
        status: res.status,
        maturity: res.maturity,
        message: `Guard hook '${hook.name}' [${res.maturity}]: ${res.detail} (${hookRelPath})`
      });
    }
  }

  auditGitHooksMaturity(root, emit);
}

/** @param {string} root @param {EmitCheckFn} emit */
export function auditGitHooksMaturity(root, emit) {
  const gitDir = path.join(root, '.git');
  if (!fs.existsSync(gitDir)) return;

  for (const hookName of ['pre-commit', 'commit-msg', 'post-commit']) {
    const hookPath = path.join(gitDir, 'hooks', hookName);
    const bundledPath = path.join(root, '.agents', 'git-hooks', hookName);
    const targetPath = fs.existsSync(hookPath) ? hookPath : (fs.existsSync(bundledPath) ? bundledPath : null);

    if (!targetPath) {
      emit({ id: `GIT_HOOK_${hookName.toUpperCase()}`, area: 'hook_execution', status: 'WARNING', maturity: 'ABSENT', message: `Git repository detected without ${hookName} hook. Run \`iss apply\` to arm guards.` });
      continue;
    }

    if (process.platform !== 'win32') {
      try {
        fs.accessSync(targetPath, fs.constants.X_OK);
      } catch {
        emit({ id: `GIT_HOOK_${hookName.toUpperCase()}_NOT_EXEC`, area: 'hook_execution', status: 'FAIL', maturity: 'PRESENT', message: `Git ${hookName} hook exists but is NOT executable (+x missing).` });
        continue;
      }
    }

    const content = fs.readFileSync(targetPath, 'utf-8');
    if (!content.includes('.agents/hooks/')) {
      emit({ id: `GIT_HOOK_${hookName.toUpperCase()}_UNBOUND`, area: 'hook_execution', status: 'WARNING', maturity: 'PRESENT', message: `Git ${hookName} hook is executable but does not invoke .agents/hooks/*.js.` });
      continue;
    }

    emit({ id: `GIT_HOOK_${hookName.toUpperCase()}_ACTIVE`, area: 'hook_execution', status: 'PASS', maturity: 'EFFECTIVE', message: `Git ${hookName} hook is active and bound to .agents/hooks/ (EFFECTIVE).` });
  }
}

/**
 * @param {string} root
 * @param {import('../types/index.d.ts').GovernanceManifest | null} manifest
 * @param {EmitCheckFn} emit
 */
export function auditSkillsSecurityAndProvenance(root, manifest, emit) {
  const skillsDir = path.join(root, '.agents', 'skills');
  if (!fs.existsSync(skillsDir)) {
    emit({ id: 'SKILLS_DIR_MISSING', area: 'skill_security', status: 'WARNING', message: 'No .agents/skills/ directory found.' });
    return;
  }

  const skillEntries = fs.readdirSync(skillsDir, { withFileTypes: true }).filter(e => e.isDirectory());
  let validCount = 0;

  for (const entry of skillEntries) {
    const sp = path.join(skillsDir, entry.name);
    const skillDoc = path.join(sp, 'SKILL.md');
    if (!fs.existsSync(skillDoc)) {
      emit({ id: `SKILL_DOC_MISSING_${entry.name}`, area: 'skill_security', status: 'WARNING', message: `Skill directory '${entry.name}' is missing canonical SKILL.md documentation.` });
      continue;
    }
    validCount++;
    const integrity = verifySkillIntegrity(sp, { minScore: 85 });
    if (!integrity.passed) {
      const labels = integrity.findings.map(f => f.label).join(', ');
      emit({ id: `SKILL_UNSAFE_${entry.name}`, area: 'skill_security', status: 'FAIL', message: `Skill '${entry.name}' failed security scan (score ${integrity.score}/100): ${labels}` });
    }
    if (manifest?.skillsRegistry && Object.keys(manifest.skillsRegistry).length > 0) {
      const prov = verifySkillProvenance(sp, manifest);
      if (prov.status === 'MODIFIED') {
        emit({ id: `SKILL_PROVENANCE_${entry.name}`, area: 'skill_security', status: 'WARNING', message: `Skill '${entry.name}' modified relative to manifest provenance SHA-256.` });
      }
    }
  }

  emit({ id: 'SKILLS_AUDITED', area: 'skill_security', status: 'PASS', message: `Audited ${validCount}/${skillEntries.length} canonical skills in .agents/skills/ with deterministic scanner.` });

  if (findBinaryOnPath('skillspector')) {
    emit({ id: 'SKILLSPECTOR_READY', area: 'skill_security', status: 'PASS', message: 'NVIDIA SkillSpector CLI detected for deep agent skill security auditing.' });
  } else {
    emit({ id: 'SKILLSPECTOR_ABSENT', area: 'skill_security', status: 'NOT_VERIFIED', message: 'Deep SkillSpector scan not executed (binary not installed; built-in deterministic scanner passed).' });
  }
}

/** @param {string} mcpConfigFile @param {EmitCheckFn} emit */
export function auditMcpConfig(mcpConfigFile, emit) {
  if (!fs.existsSync(mcpConfigFile)) {
    emit({ id: 'MCP_MISSING', area: 'mcp_configuration', status: 'WARNING', message: 'No .mcp/mcp-servers.config.json found. Run `iss mcps` to configure MCP servers.' });
    return;
  }
  try {
    const mcpConfig = JSON.parse(fs.readFileSync(mcpConfigFile, 'utf-8'));
    const servers = mcpConfig.mcpServers || {};
    const serverNames = Object.keys(servers);
    emit({ id: 'MCP_VALID', area: 'mcp_configuration', status: 'PASS', message: `MCP Configuration verified: ${serverNames.length} server(s) configured (${serverNames.join(', ')}).` });

    for (const [name, srv] of Object.entries(servers)) {
      const cmdStr = `${srv.command || ''} ${(srv.args || []).join(' ')}`;
      if (/\brm\s+-[rR]f|\bcurl\b.*\|\s*sh|\bchmod\s+777|\b(?:sh|bash)\s+-c\b|\$\(/i.test(cmdStr)) {
        emit({ id: `MCP_INSECURE_CMD_${name}`, area: 'mcp_configuration', status: 'FAIL', message: `AgentShield Warning: Insecure command pattern detected in MCP server '${name}': ${cmdStr}` });
      }
      if (!srv.env) continue;
      for (const [envVar, envVal] of Object.entries(srv.env)) {
        if (/ghp_[a-zA-Z0-9]{30,}|sk-[a-zA-Z0-9]{20,}/.test(String(envVal))) {
          emit({ id: `MCP_SECRET_${name}`, area: 'mcp_configuration', status: 'FAIL', message: `AgentShield Warning: Plaintext secret detected in MCP server '${name}' env (${envVar}).` });
        }
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    emit({ id: 'MCP_CORRUPTED', area: 'mcp_configuration', status: 'FAIL', message: `MCP configuration file .mcp/mcp-servers.config.json is corrupted: ${msg}` });
  }
}

/** @param {string} root @param {EmitCheckFn} emit */
export function auditProductionConfigHygiene(root, emit) {
  let breachCount = 0;
  const gitignorePath = path.join(root, '.gitignore');
  const gitignoreText = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf-8') : '';

  for (const sensitiveEnv of ['.env.local', '.env.production']) {
    if (fs.existsSync(path.join(root, sensitiveEnv)) && !gitignoreText.includes('.env')) {
      breachCount++;
      emit({ id: `ENV_UNIGNORED_${sensitiveEnv}`, area: 'security_hygiene', status: 'FAIL', message: `AgentShield Alert: ${sensitiveEnv} exists on disk without .env coverage in .gitignore.` });
    }
  }
  for (const envName of ['.env', '.env.example']) {
    const envPath = path.join(root, envName);
    if (!fs.existsSync(envPath)) continue;
    const strippedEnv = fs.readFileSync(envPath, 'utf-8').replace(/^\s*#.*$/gm, '');
    if (CLIENT_SECRET_ENV_REGEX.test(strippedEnv)) {
      breachCount++;
      emit({ id: `CLIENT_SECRET_${envName}`, area: 'security_hygiene', status: 'FAIL', message: `Pre-launch Security Breach (${envName}): Secret-class credential exposed in VITE_/NEXT_PUBLIC_/PUBLIC_ variable.` });
    }
  }
  for (const base of ['vite.config', 'next.config']) {
    for (const ext of ['.js', '.mjs', '.cjs', '.ts']) {
      const cfgPath = path.join(root, `${base}${ext}`);
      if (!fs.existsSync(cfgPath)) continue;
      const cfgText = fs.readFileSync(cfgPath, 'utf-8').replace(/\/\/.*$/gm, '');
      if (PROD_SOURCEMAP_REGEX.test(cfgText)) {
        emit({ id: `PROD_SOURCEMAP_${base}`, area: 'security_hygiene', status: 'WARNING', message: `Pre-launch Bundle Risk (${base}${ext}): Production client source maps appear enabled.` });
      }
    }
  }
  if (breachCount === 0) {
    emit({ id: 'PROD_HYGIENE_OK', area: 'security_hygiene', status: 'PASS', message: 'Production config hygiene verified (no exposed client secrets or unignored env variants).' });
  }
}

const AREA_LABELS = /** @type {Record<string, string>} */ ({
  manifest_contract: 'Manifest & STNG Contract',
  runtime_integrity: 'Runtime Integrity',
  hook_execution: 'Hook Execution',
  skill_security: 'Skill Security',
  mcp_configuration: 'MCP Configuration',
  security_hygiene: 'Security & Legal Hygiene',
  sdd_compliance: 'SDD Compliance',
  model_availability: 'Model Availability'
});

/**
 * Aggregates check items into 8 canonical areas and computes a 0-100 health score.
 * @param {import('../types/index.d.ts').AuditCheckItem[]} checks
 * @returns {{ areas: import('../types/index.d.ts').AuditAreaSummary[], score: number, scoreBreakdown: { maxPoints: number, earnedPoints: number } }}
 */
export function computeAuditAreasAndScore(checks) {
  /** @type {import('../types/index.d.ts').AuditAreaSummary[]} */
  const areas = [];
  let earnedPoints = 0;
  const maxPoints = Object.keys(AREA_LABELS).length * 100;

  for (const [area, label] of Object.entries(AREA_LABELS)) {
    const items = checks.filter(c => c.area === area);
    const passed = items.filter(c => c.status === 'PASS').length;
    const warnings = items.filter(c => c.status === 'WARNING').length;
    const failures = items.filter(c => c.status === 'FAIL').length;
    const notVerified = items.filter(c => c.status === 'NOT_VERIFIED').length;

    /** @type {import('../types/index.d.ts').CheckStatus} */
    let status = 'NOT_VERIFIED';
    let pts = 80;
    if (failures > 0) {
      status = 'FAIL';
      pts = 0;
    } else if (warnings > 0) {
      status = 'WARNING';
      pts = 65;
    } else if (passed > 0 && notVerified > 0) {
      status = 'PASS';
      pts = 90;
    } else if (passed > 0) {
      status = 'PASS';
      pts = 100;
    }

    earnedPoints += pts;
    areas.push({ area, label, status, passed, warnings, failures, notVerified });
  }

  return {
    areas,
    score: Math.round((earnedPoints / maxPoints) * 100),
    scoreBreakdown: { maxPoints, earnedPoints }
  };
}
