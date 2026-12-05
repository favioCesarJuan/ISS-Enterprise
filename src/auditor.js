/**
 * ==============================================================================
 * 🩺 ISS-ENTERPRISE: GOVERNANCE DRIFT AUDITOR & HEALTH SCORECARD
 * ==============================================================================
 * Verifies active project alignment against generated governance contracts:
 * - Manifest & ISS-STNG contract compatibility + hook SHA-256 integrity
 * - Hook maturity (PRESENT -> VALID -> EFFECTIVE)
 * - Deterministic skill security & provenance verification
 * - Explicit 4-state results (PASS, WARNING, FAIL, NOT_VERIFIED) + 0-100 score
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { auditSpecDrift } from './spec-checker.js';
import { auditProjectLegalCompliance } from '../.agents/hooks/post-edit-legal-check.js';
import { auditAppStoreCompliance } from '../.agents/hooks/app-store-compliance-guard.js';
import { findBinaryOnPath, checkNodeCveBaseline, loadEffectivePolicy } from '../.agents/hooks/policy-loader.js';
import { readGovernanceManifest } from './manifest.js';
import { detectAvailableFleet } from './fleet-manager.js';
import {
  auditManifestAndContract,
  auditHookExecution,
  auditSkillsSecurityAndProvenance,
  auditMcpConfig,
  auditProductionConfigHygiene,
  computeAuditAreasAndScore
} from './auditor-checks.js';

const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  gold: '\x1b[38;5;220m'
};

/**
 * Runs a complete governance audit on a target directory.
 * @param {string} [targetDir]
 * @param {import('../types/index.d.ts').AuditOptions} [options]
 * @returns {import('../types/index.d.ts').AuditReport}
 */
export function runGovernanceAudit(targetDir = process.cwd(), options = {}) {
  const root = path.resolve(targetDir);
  const fastMode = Boolean(options.fast);
  /** @type {import('../types/index.d.ts').AuditCheckItem[]} */
  const checks = [];
  /** @type {string[]} */
  const passed = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const failures = [];
  /** @type {string[]} */
  const notVerified = [];

  /** @param {import('../types/index.d.ts').AuditCheckItem} item */
  const emit = (item) => {
    checks.push(item);
    if (item.status === 'PASS') passed.push(item.message);
    else if (item.status === 'WARNING') warnings.push(item.message);
    else if (item.status === 'FAIL') failures.push(item.message);
    else notVerified.push(item.message);
  };

  const agentsDir = path.join(root, '.agents');
  if (!fs.existsSync(agentsDir)) {
    emit({ id: 'AGENTS_DIR_MISSING', area: 'runtime_integrity', status: 'FAIL', message: 'Missing .agents governance directory. Has this project been initialized with iss?' });
    const summary = computeAuditAreasAndScore(checks);
    return { targetDir: root, passed, warnings, failures, notVerified, checks, ...summary, mode: fastMode ? 'fast' : 'standard', ok: false };
  }
  emit({ id: 'AGENTS_DIR_OK', area: 'runtime_integrity', status: 'PASS', message: 'Governance directory .agents exists.' });

  const manifest = readGovernanceManifest(root);
  auditManifestAndContract(root, manifest, emit);
  auditHookExecution(root, fastMode, emit);
  auditRuntimeAndContext(root, agentsDir, emit);
  auditSkillsSecurityAndProvenance(root, manifest, emit);
  auditMcpConfig(path.join(root, '.mcp', 'mcp-servers.config.json'), emit);
  auditHygieneAndCompliance(root, agentsDir, options, emit);
  auditSddAndFleet(root, options, emit);

  const summary = computeAuditAreasAndScore(checks);
  const strictUnverified = Boolean(options.strictUnverified);
  return {
    targetDir: root,
    passed,
    warnings,
    failures,
    notVerified,
    checks,
    ...summary,
    mode: fastMode ? 'fast' : 'standard',
    ok: failures.length === 0 && (!strictUnverified || notVerified.length === 0)
  };
}

/**
 * @param {string} root
 * @param {string} agentsDir
 * @param {(item: import('../types/index.d.ts').AuditCheckItem) => void} emit
 */
function auditRuntimeAndContext(root, agentsDir, emit) {
  const nodeBaseline = checkNodeCveBaseline(process.version);
  emit({ id: 'NODE_CVE_BASELINE', area: 'runtime_integrity', status: nodeBaseline.status, message: nodeBaseline.details });

  const lockFile = path.join(agentsDir, 'framework-lock.json');
  if (fs.existsSync(lockFile)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockFile, 'utf-8'));
      emit({ id: 'FRAMEWORK_LOCK_OK', area: 'runtime_integrity', status: 'PASS', message: `Framework lock active: ${lock.framework || 'ISS-Enterprise'} v${lock.version || 'unknown'}.` });
    } catch {
      emit({ id: 'FRAMEWORK_LOCK_INVALID', area: 'runtime_integrity', status: 'WARNING', message: '.agents/framework-lock.json exists but could not be parsed.' });
    }
  } else {
    emit({ id: 'FRAMEWORK_LOCK_ABSENT', area: 'runtime_integrity', status: 'NOT_VERIFIED', message: 'Framework lock absent (.agents/framework-lock.json not present).' });
  }

  const auditLogFile = path.join(agentsDir, 'audit_log.json');
  if (fs.existsSync(auditLogFile)) {
    try {
      const logs = JSON.parse(fs.readFileSync(auditLogFile, 'utf-8'));
      emit({ id: 'AUDIT_LOG_OK', area: 'runtime_integrity', status: 'PASS', message: `Audit log ledger (${path.basename(auditLogFile)}) online with ${Array.isArray(logs) ? logs.length : 0} entries.` });
    } catch {
      emit({ id: 'AUDIT_LOG_INVALID', area: 'runtime_integrity', status: 'WARNING', message: `${path.basename(auditLogFile)} is present but invalid JSON.` });
    }
  }

  const instinctsFile = path.join(agentsDir, 'instincts.md');
  if (fs.existsSync(instinctsFile)) {
    const count = fs.readFileSync(instinctsFile, 'utf-8').split('\n').filter(l => l.startsWith('### ')).length;
    emit({ id: 'INSTINCTS_OK', area: 'runtime_integrity', status: 'PASS', message: `Tactical instincts file active with ${count} learned heuristics.` });
  } else {
    emit({ id: 'INSTINCTS_MISSING', area: 'runtime_integrity', status: 'WARNING', message: 'Missing .agents/instincts.md. Run `iss apply` or `iss init` to enable continuous learning.' });
  }

  const projectCtxFile = path.join(agentsDir, 'project-context.json');
  if (fs.existsSync(projectCtxFile)) {
    try {
      const ctx = JSON.parse(fs.readFileSync(projectCtxFile, 'utf-8'));
      emit({ id: 'PROJECT_CONTEXT_OK', area: 'runtime_integrity', status: 'PASS', message: `Project context verified: domain='${ctx.domain || 'General'}', arch='${ctx.architecturePattern || 'Adaptive'}', rigidity='${ctx.shieldRigidity || 'standard'}'.` });
      if (ctx.interviewCompleted === false) {
        emit({ id: 'INTERVIEW_INCOMPLETE', area: 'runtime_integrity', status: 'WARNING', message: 'Project context uses automated defaults (interviewCompleted=false). Run `iss init --reconfigure` or complete the AI Discovery Gate.' });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      emit({ id: 'PROJECT_CONTEXT_INVALID', area: 'runtime_integrity', status: 'FAIL', message: `.agents/project-context.json is corrupted or invalid JSON: ${msg}` });
    }
  }
}

/**
 * @param {string} root
 * @param {string} agentsDir
 * @param {import('../types/index.d.ts').AuditOptions} options
 * @param {(item: import('../types/index.d.ts').AuditCheckItem) => void} emit
 */
function auditHygieneAndCompliance(root, agentsDir, options, emit) {
  const effectivePolicy = loadEffectivePolicy(root);
  const packageJsonPath = path.join(root, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (!effectivePolicy.allowTailwind && (deps.tailwindcss || deps['@tailwindcss/vite'] || deps.nativewind)) {
        emit({ id: 'STYLING_DRIFT', area: 'security_hygiene', status: 'FAIL', message: 'Styling Policy Violation: TailwindCSS found in package.json but forbidden by project governance contract.' });
      } else {
        emit({ id: 'STYLING_OK', area: 'security_hygiene', status: 'PASS', message: `package.json dependencies conform to styling governance (allowTailwind=${effectivePolicy.allowTailwind}).` });
      }
    } catch {
      emit({ id: 'PKG_JSON_INVALID', area: 'security_hygiene', status: 'WARNING', message: 'package.json exists but could not be parsed.' });
    }
  }

  const gitignorePath = path.join(root, '.gitignore');
  const gitignore = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf-8') : '';
  if (fs.existsSync(path.join(root, '.env'))) {
    emit({ id: 'GITIGNORE_DOTENV', area: 'security_hygiene', status: gitignore.includes('.env') ? 'PASS' : 'FAIL', message: gitignore.includes('.env') ? '.env file is properly ignored by .gitignore.' : 'AgentShield Alert: .env file exists on disk but is NOT ignored in .gitignore! Secrets at risk.' });
  }
  if (fs.existsSync(path.join(agentsDir, 'theme.local.json'))) {
    emit({ id: 'GITIGNORE_THEME_LOCAL', area: 'security_hygiene', status: gitignore.includes('theme.local.json') ? 'PASS' : 'WARNING', message: gitignore.includes('theme.local.json') ? '.agents/theme.local.json is ignored by .gitignore.' : 'Privacy Notice: .agents/theme.local.json exists without being listed in .gitignore.' });
  }

  auditProductionConfigHygiene(root, emit);

  const semgrepConfig = path.join(root, '.semgrep.yml');
  if (!fs.existsSync(semgrepConfig)) {
    emit({ id: 'SEMGREP_MISSING', area: 'security_hygiene', status: 'WARNING', message: 'No .semgrep.yml found. Run `iss apply` to generate SAST rules.' });
  } else {
    emit({ id: 'SEMGREP_READY', area: 'security_hygiene', status: 'PASS', message: 'Semgrep AST security rules file (.semgrep.yml) is active.' });
    if (!findBinaryOnPath('semgrep')) {
      emit({ id: 'SEMGREP_CLI_ABSENT', area: 'security_hygiene', status: 'NOT_VERIFIED', message: 'semgrep CLI is not installed locally (SAST rules not executed).' });
    }
  }

  const legalAudit = auditProjectLegalCompliance(root);
  if (!legalAudit.appSurfaceDetected) {
    emit({ id: 'LEGAL_NOT_APPLICABLE', area: 'security_hygiene', status: 'NOT_VERIFIED', message: 'Legal compliance surface not detected (no public web/auth/upload surface).' });
  } else {
    for (const m of legalAudit.passed) emit({ id: 'LEGAL_PASS', area: 'security_hygiene', status: 'PASS', message: m });
    for (const m of legalAudit.warnings) emit({ id: 'LEGAL_WARN', area: 'security_hygiene', status: 'WARNING', message: m });
    for (const m of legalAudit.failures) emit({ id: 'LEGAL_FAIL', area: 'security_hygiene', status: 'FAIL', message: m });
  }

  const storeReport = auditAppStoreCompliance(root);
  if (!storeReport.mobileSurfaceDetected) {
    emit({ id: 'APPSTORE_NOT_APPLICABLE', area: 'security_hygiene', status: 'NOT_VERIFIED', message: 'App Store compliance skipped (no mobile app surface detected).' });
  } else {
    emit({ id: 'APPSTORE_SURFACE', area: 'security_hygiene', status: 'PASS', message: `Mobile surface detected (${storeReport.targets.map(t => t.relPath).join(', ') || 'configured'}).` });
    const guardPath = path.join(agentsDir, 'hooks', 'app-store-compliance-guard.js');
    emit({ id: 'APPSTORE_GUARD', area: 'security_hygiene', status: fs.existsSync(guardPath) ? 'PASS' : 'WARNING', message: fs.existsSync(guardPath) ? 'App Store compliance guard hook present at .agents/hooks/app-store-compliance-guard.js.' : 'Mobile app detected, but .agents/hooks/app-store-compliance-guard.js is missing.' });
    for (const issue of storeReport.issues) {
      const mustFail = issue.ruleId === 'APPSTORE_READINESS_FAILED' || (Boolean(options.strictAppStore) && issue.severity === 'CRITICAL');
      emit({ id: issue.ruleId, area: 'security_hygiene', status: mustFail ? 'FAIL' : 'WARNING', message: `[App Store] ${issue.message}` });
    }
  }
}

/**
 * @param {string} root
 * @param {import('../types/index.d.ts').AuditOptions} options
 * @param {(item: import('../types/index.d.ts').AuditCheckItem) => void} emit
 */
function auditSddAndFleet(root, options, emit) {
  const specAudit = auditSpecDrift(root, { ...options, runTests: options.runSpecTests });
  if (specAudit.specsFound === 0) {
    emit({ id: 'SDD_NO_SPECS', area: 'sdd_compliance', status: 'NOT_VERIFIED', message: 'SDD Spec Drift check ready (no docs/designs/*.md specs present yet).' });
  } else {
    for (const m of specAudit.passed) emit({ id: 'SDD_PASS', area: 'sdd_compliance', status: 'PASS', message: m });
    for (const m of specAudit.warnings) emit({ id: 'SDD_WARN', area: 'sdd_compliance', status: 'WARNING', message: m });
    for (const m of specAudit.failures) emit({ id: 'SDD_FAIL', area: 'sdd_compliance', status: 'FAIL', message: m });
    for (const m of specAudit.notVerified || []) emit({ id: 'SDD_UNVERIFIED', area: 'sdd_compliance', status: 'NOT_VERIFIED', message: m });
  }

  const fleet = detectAvailableFleet({ rootDir: root });
  if (fleet.fallbackUsed) {
    emit({ id: 'FLEET_UNCONFIGURED', area: 'model_availability', status: 'NOT_VERIFIED', message: 'No provider API keys configured; fleet uses recommended defaults (UNVERIFIED).' });
  } else {
    emit({ id: 'FLEET_CONFIGURED', area: 'model_availability', status: 'PASS', message: `Configured fleet providers: ${(fleet.configuredProviders || []).join(', ')} (Registry: ${fleet.registryVersion}).` });
    emit({ id: 'FLEET_LIVE_UNPROBED', area: 'model_availability', status: 'NOT_VERIFIED', message: 'Live provider API reachability not probed during offline audit.' });
  }
}

/**
 * Formats and prints an audit report with Scorecard to the console.
 * @param {import('../types/index.d.ts').AuditReport} report
 */
export function printAuditReport(report) {
  console.log(`\n${c.bold}${c.gold}🩺 ISS-ENTERPRISE GOVERNANCE HEALTH SCORECARD${c.reset}`);
  console.log(`${c.dim}Target: ${report.targetDir} | Mode: ${report.mode || 'standard'}${c.reset}`);
  if (typeof report.score === 'number') {
    const scoreColor = report.score >= 85 ? c.green : report.score >= 60 ? c.yellow : c.red;
    console.log(`${c.bold}Overall Governance Score:${c.reset} ${scoreColor}${c.bold}${report.score}/100${c.reset}`);
  }
  console.log('----------------------------------------------------');
  for (const area of report.areas || []) {
    const badge = area.status === 'PASS' ? `${c.green}PASS${c.reset}` : area.status === 'WARNING' ? `${c.yellow}WARNING${c.reset}` : area.status === 'FAIL' ? `${c.red}FAIL${c.reset}` : `${c.cyan}NOT_VERIFIED${c.reset}`;
    console.log(`  ${area.label.padEnd(28)} ${badge}`);
  }
  console.log('----------------------------------------------------');
  for (const item of report.passed) console.log(`  \x1b[32m✔ [OK]\x1b[0m ${item}`);
  for (const item of report.warnings) console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${item}`);
  for (const item of report.notVerified || []) console.log(`  \x1b[36m? [NOT_VERIFIED]\x1b[0m ${item}`);
  for (const item of report.failures) console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${item}`);
  console.log('----------------------------------------------------');
  if (report.ok) {
    console.log(`\x1b[32m${c.bold}RESULT: Governance intact (${report.score ?? 100}/100).${c.reset}\n`);
  } else {
    console.log(`\x1b[31m${c.bold}RESULT: Governance drift or contract breaches detected (${report.failures.length} failures).${c.reset}\n`);
  }
}
