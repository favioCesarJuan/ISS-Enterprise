/**
 * ==============================================================================
 * 🛠️ ISS-ENTERPRISE: MODULAR CLI SUBCOMMAND HANDLERS
 * ==============================================================================
 * Implements CLI subcommands for scaffolding, skills, MCPs, fleet verification,
 * updates, SDD spec lifecycle + Cold Review, legal & mobile store compliance.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectProject } from './detector.js';
import { investigateCustomChoice, runLifecycleAdvisor } from './advisor.js';
import { detectAvailableFleet, allocateCrewToFleet, verifyLocalOllamaAvailability } from './fleet-manager.js';
import { recommendSkillsForArchetype, compactAndFuseSkills, createNewSkill } from './skill-engine.js';
import { configureIndispensableTriad } from './mcp-engine.js';
import { scaffoldGreenfield } from './scaffolder.js';
import { generateGovernanceArchitecture } from './generator.js';
import { runGovernanceAudit } from './auditor.js';
import { runFrameworkUpdate } from './updater.js';
import { resolveTheme, printCrewThemeNotice, getHookLabel, getZoneName } from './themes.js';
import { createSpecTemplate, auditSpecDrift } from './spec-checker.js';
import { buildColdReviewPacket, runColdReview } from './cold-reviewer.js';
import { auditProjectLegalCompliance } from '../.agents/hooks/post-edit-legal-check.js';
import { checkAndAutoUpdate } from '../.agents/hooks/session-auto-update.js';
import { auditAppStoreCompliance, initReadinessTemplate, installUpstreamPlaybook } from '../.agents/hooks/app-store-compliance-guard.js';

export const c = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m', red: '\x1b[31m', green: '\x1b[32m',
  yellow: '\x1b[33m', blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m',
  white: '\x1b[37m', gold: '\x1b[38;5;220m', silver: '\x1b[38;5;250m'
};

export function printBanner() {
  console.log(`
${c.gold}    ██╗███████╗███████╗    ███████╗███╗   ██╗████████╗███████╗██████╗ 
    ██║██╔════╝██╔════╝    ██╔════╝████╗  ██║╚══██╔══╝██╔════╝██╔══██╗
    ██║███████╗███████╗    █████╗  ██╔██╗ ██║   ██║   █████╗  ██████╔╝
    ██║╚════██║╚════██║    ██╔══╝  ██║╚██╗██║   ██║   ██╔══╝  ██╔══██╗
    ██║███████║███████║    ███████╗██║ ╚████║   ██║   ███████╗██║  ██║
    ╚═╝╚══════╝╚══════╝    ╚══════╝╚═╝  ╚═══╝   ╚═╝   ╚══════╝╚═╝  ╚═╝${c.reset}
  ${c.bold}${c.silver}ISS-ENTERPRISE: MULTI-STACK GOVERNANCE & SCAFFOLDING CLI${c.reset}
  ${c.dim}Standard Technical Governance // Optional Naval (--theme=naval) or Private Local Theme (--theme=local)${c.reset}
`);
}

/** @param {readline.Interface} rl @param {string} query @returns {Promise<string>} */
export const promptUser = (rl, query) => new Promise(resolve => rl.question(query, resolve));

/** @param {string[]} [args] */
export function handleTheme(args = []) {
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  printCrewThemeNotice(resolveTheme(args, { rootDir: targetDir }), { rootDir: targetDir });
}

/** @param {string[]} args */
export async function handleNew(args) {
  const useOfficialCli = args.includes('--official-cli');
  const positional = args.filter(a => !a.startsWith('-'));
  const projectName = positional[0];
  if (!projectName) {
    console.error(`${c.red}Error: Project name required. Example: iss new my-app${c.reset}`);
    process.exit(1);
  }
  const targetDir = path.resolve(positional[1] || process.cwd(), projectName);
  printBanner();
  console.log(`${c.bold}🏗️  SCAFFOLDING NEW GREENFIELD PROJECT:${c.reset} ${c.gold}${projectName}${c.reset}\n${c.dim}Target Directory: ${targetDir}${c.reset}\n`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const templates = [
      { id: 'monorepo', label: 'Fullstack Monorepo (Next.js + NestJS + Expo + Turborepo)' },
      { id: 'astro-portal', label: 'Content Portal & SSG (Astro + Biome + Mixed CSS/Tailwind)' },
      { id: 'python-rag', label: 'Data Engineering & RAG Pipeline (Python + Docker + Headless)' },
      { id: 'backend-api', label: 'Microservicio Backend API (FastAPI / NestJS / Go)' },
      { id: 'minimal', label: 'Scripting Minimalista & Modular' },
      { id: 'custom', label: '[Otra / Personalizada]' }
    ];
    templates.forEach((t, i) => console.log(`  ${c.cyan}[${i + 1}]${c.reset} ${t.label}`));
    const choice = await promptUser(rl, `\n${c.yellow}Selecciona plantilla [1-${templates.length}]: ${c.reset}`);
    const idx = parseInt(choice.trim(), 10) - 1;
    let selectedTemplate = (idx >= 0 && idx < templates.length) ? templates[idx].id : 'monorepo';
    let customStack = null;
    if (selectedTemplate === 'custom') {
      const customName = await promptUser(rl, `${c.magenta}Describe la arquitectura/stack deseado: ${c.reset}`);
      console.log(`${c.green}⚡ [INVESTIGACIÓN AUTÓNOMA]:${c.reset} ${investigateCustomChoice('stack', customName).recommendation}`);
      customStack = customName;
      selectedTemplate = customName;
    }
    const projectSummary = await promptUser(rl, `${c.yellow}Describe brevemente el propósito/dominio del proyecto [Enter = omitir]: ${c.reset}`);
    const scaffolded = scaffoldGreenfield(targetDir, { archetype: selectedTemplate, purpose: selectedTemplate, projectName, useOfficialCli });
    console.log(`Scaffolded ${c.green}${scaffolded.length} files.${c.reset}`);
    const profile = detectProject(targetDir);
    const fleetProfile = detectAvailableFleet();
    generateGovernanceArchitecture(targetDir, {
      archetype: profile.archetype, techStack: profile.techStack, stylingStrategy: profile.stylingStrategy || 'MIXED_CSS_TAILWIND',
      project_purpose: customStack || selectedTemplate, project_summary: projectSummary.trim() || profile.summary
    }, allocateCrewToFleet(fleetProfile.detectedProviders), configureIndispensableTriad({ preferredModel: fleetProfile.detectedProviders[0] || 'gemini' }), {
      interviewCompleted: Boolean(projectSummary.trim()), createInitialSpec: true
    });
    const initialAudit = runGovernanceAudit(targetDir, { fast: true });
    console.log(`\n${c.green}${c.bold}✅ New project '${projectName}' ready at:${c.reset} ${targetDir} (Governance Score: ${initialAudit.score ?? 100}/100)\n`);
  } finally { rl.close(); }
}

/** @param {string[]} args */
export async function handleSkills(args) {
  const positional = args.filter(a => !a.startsWith('-'));
  const sub = positional[0] || 'list';
  const targetDir = positional[1] || process.cwd();
  printBanner();
  if (sub === 'list') {
    const profile = detectProject(targetDir);
    console.log(`${c.bold}Active & Recommended Skills for ${c.cyan}${targetDir}${c.reset}:`);
    recommendSkillsForArchetype(profile.archetype, profile.techStack).forEach(s => console.log(`  - ${c.green}${s}${c.reset}`));
    return;
  }
  if (sub === 'compact') {
    const isDryRun = args.includes('--dry-run');
    console.log(`${isDryRun ? `${getHookLabel('sim')} ` : ''}${c.bold}Compacting skills in ${c.cyan}${targetDir}${c.reset}${isDryRun ? ` [${getZoneName('simBay', { rootDir: targetDir })} / DRY RUN]` : ''}...`);
    const fused = compactAndFuseSkills(targetDir, { dryRun: isDryRun, writeToDisk: !isDryRun });
    fused.forEach(f => console.log(`  - ${c.gold}${f.canonicalName}${c.reset} (${f.sourceSkills.length} source skills fused)`));
    if (!isDryRun) console.log(`${c.green}✅ Persisted canonical skills to .agents/skills/<domain>/SKILL.md${c.reset}`);
    return;
  }
  if (sub === 'create') {
    const skillName = positional[1];
    if (!skillName) { console.error(`${c.red}Error: Skill name required.${c.reset}`); return; }
    const created = createNewSkill(positional[2] || process.cwd(), skillName, { description: `Custom skill ${skillName} created via ISS-Enterprise CLI.` });
    console.log(`${c.green}Created canonical skill:${c.reset} ${created.path}`);
  }
}

/** @param {string[]} args */
export async function handleMcps(args) {
  printBanner();
  if (args[0] === 'warmup') {
    const target = path.resolve(args[1] || process.cwd());
    const warmupScript = path.join(target, 'scripts/warmup-mcp.sh');
    try {
      if (fs.existsSync(warmupScript)) execFileSync('bash', [warmupScript], { stdio: 'inherit', cwd: target });
      else execFileSync('npx', ['codebase-memory-mcp', 'index', '.'], { stdio: 'inherit', cwd: target });
    } catch { /* fallback: indexer executes offline/next agent turn */
      console.log(`ℹ️  codebase-memory-mcp will index automatically on first agent request.`);
    }
    return;
  }
  const targetDir = args[0] || process.cwd();
  console.log(`${c.bold}Indispensable MCP Triad for ${c.cyan}${targetDir}${c.reset}:\n  1. context7\n  2. codebase-memory-mcp\n  3. github`);
  const outConfig = path.join(path.resolve(targetDir), '.mcp/mcp-servers.config.json');
  fs.mkdirSync(path.dirname(outConfig), { recursive: true });
  fs.writeFileSync(outConfig, JSON.stringify(configureIndispensableTriad({}).recommendedConfig, null, 2), 'utf-8');
  console.log(`\n${c.green}Configured .mcp/mcp-servers.config.json successfully.${c.reset}`);
}

/** @param {string[]} args */
export async function handleFleet(args) {
  const shouldVerify = args.includes('verify') || args.includes('--verify-models');
  const targetDir = args.find(a => !a.startsWith('-') && a !== 'status' && a !== 'verify') || process.cwd();
  const fleet = detectAvailableFleet({ rootDir: targetDir });
  const ollama = shouldVerify ? await verifyLocalOllamaAvailability() : null;
  if (args.includes('--json')) { console.log(JSON.stringify({ fleet, ollama }, null, 2)); return { fleet, ollama }; }
  printBanner();
  console.log(`${c.bold}🤖 FLEET & MODEL REGISTRY STATUS${c.reset} (${fleet.registrySource} @ ${fleet.registryVersion})`);
  console.log(`  Configured Providers: ${fleet.configuredProviders?.length ? fleet.configuredProviders.join(', ') : 'None (using unverified defaults)'}`);
  console.log(`  Local Ollama Runner:  ${fleet.hasLocalRunner ? 'Detected' : 'Not detected'}`);
  if (ollama) console.log(`  Ollama Live Probe:    ${ollama.reachable ? `Reachable (${ollama.models.length} models)` : `Unreachable (${ollama.error})`}`);
  return { fleet, ollama };
}

/** @param {string[]} args */
export async function handleUpdate(args) {
  const srcArg = args.find(a => a.startsWith('--source='));
  const res = await runFrameworkUpdate(args.find(a => !a.startsWith('-')) || process.cwd(), {
    checkOnly: args.includes('--check'),
    yes: args.includes('--yes') || args.includes('-y'),
    source: srcArg ? srcArg.slice('--source='.length) : undefined
  });
  if (res && (res.aborted || res.success === false)) process.exitCode = 1;
}

/** @param {string[]} args */
export async function handleAdvise(args) {
  await runLifecycleAdvisor(args.find(a => !a.startsWith('-')) || process.cwd(), { yes: args.includes('--yes') || args.includes('-y') });
}

/** @param {string[]} rest */
function handleSpecNew(rest) {
  const positional = rest.filter(a => !a.startsWith('-'));
  const slug = positional[0];
  if (!slug) { console.error(`${c.red}Error: Spec slug required. Example: iss spec new auth-flow${c.reset}`); process.exitCode = 1; return null; }
  const targetDir = positional[1] || process.cwd();
  const titleArg = rest.find(a => a.startsWith('--title='));
  try {
    const created = createSpecTemplate(targetDir, slug, { dryRun: rest.includes('--dry-run'), force: rest.includes('--force'), title: titleArg ? titleArg.slice('--title='.length) : undefined });
    console.log(created.dryRun ? `${getHookLabel('sim')} ${c.yellow}[DRY-RUN] Would create spec:${c.reset} ${created.relPath}` : `${c.green}Created SDD spec:${c.reset} ${created.relPath}`);
    return created;
  } catch (err) {
    console.error(`${c.red}Error: ${err instanceof Error ? err.message : String(err)}${c.reset}`);
    process.exitCode = 1;
    return null;
  }
}

/** @param {string[]} rest */
async function handleSpecReview(rest) {
  const positional = rest.filter(a => !a.startsWith('-'));
  const slug = positional[0];
  if (!slug) { console.error(`${c.red}Error: Spec slug required. Example: iss spec review auth-flow${c.reset}`); process.exitCode = 1; return null; }
  try {
    const res = await runColdReview(positional[1] || process.cwd(), slug, { liveLlm: rest.includes('--llm') });
    if (rest.includes('--json')) { console.log(JSON.stringify(res, null, 2)); }
    else {
      console.log(`\n${c.bold}${c.gold}🔎 ZERO-CONTEXT COLD REVIEW:${c.reset} ${res.specPath}`);
      for (const g of res.gates) console.log(`  ${g.passed ? '\x1b[32m✔ [PASS]' : '\x1b[31m✖ [ABORT]'} ${g.gate}: ${g.details}`);
      if (res.llmVerdict) console.log(`  🤖 Cross-Model Critic: ${res.llmVerdict}`);
      console.log(`Verdict: ${res.verdict === 'PASS' ? c.green : c.red}${res.verdict}${c.reset}\n`);
    }
    if (res.verdict === 'ABORT' && !rest.includes('--no-exit')) process.exitCode = 1;
    return res;
  } catch (err) {
    console.error(`${c.red}Error: ${err instanceof Error ? err.message : String(err)}${c.reset}`);
    process.exitCode = 1;
    return null;
  }
}

/** @param {string[]} rest */
function handleSpecCheck(rest) {
  const targetDir = rest.find(a => !a.startsWith('-')) || process.cwd();
  const report = auditSpecDrift(targetDir, { runTests: rest.includes('--run-tests') });
  if (rest.includes('--json')) { console.log(JSON.stringify(report, null, 2)); }
  else {
    console.log(`\n${c.bold}${c.gold}📐 SDD SPECIFICATION DRIFT CHECK${c.reset} (${path.resolve(targetDir)})`);
    if (report.specsFound === 0) console.log(`  \x1b[32m✔ [OK]\x1b[0m No SDD specs found under docs/designs/.`);
    else {
      report.passed.forEach(m => console.log(`  \x1b[32m✔ [OK]\x1b[0m ${m}`));
      report.warnings.forEach(m => console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${m}`));
      report.failures.forEach(m => console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${m}`));
    }
  }
  if (!report.ok && !rest.includes('--no-exit')) process.exitCode = 1;
  return report;
}

/** @param {string[]} args */
export async function handleSpec(args) {
  const sub = args[0] || 'check';
  const rest = args.slice(1);
  if (sub === 'new') return handleSpecNew(rest);
  if (sub === 'review') return handleSpecReview(rest);
  if (sub === 'review-packet') {
    const pos = rest.filter(a => !a.startsWith('-'));
    if (!pos[0]) { console.error(`${c.red}Error: Spec slug required.${c.reset}`); process.exitCode = 1; return null; }
    try { const pkt = buildColdReviewPacket(pos[1] || process.cwd(), pos[0]); console.log(JSON.stringify(pkt, null, 2)); return pkt; }
    catch (err) { console.error(`${c.red}Error: ${err instanceof Error ? err.message : String(err)}${c.reset}`); process.exitCode = 1; return null; }
  }
  if (sub === 'check' || sub === 'drift') return handleSpecCheck(rest);
  console.error(`${c.red}Unknown spec subcommand '${sub}'. Use 'iss spec new|check|review|review-packet'.${c.reset}`);
  process.exitCode = 1;
}

/** @param {string[]} args */
export async function handleLegal(args) {
  const report = auditProjectLegalCompliance(args.find(a => !a.startsWith('-')) || process.cwd());
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`\n${c.bold}${c.gold}⚖️  ISS-ENTERPRISE LEGAL & COMPLIANCE PREFLIGHT${c.reset}`);
    report.passed.forEach(m => console.log(`  \x1b[32m✔ [OK]\x1b[0m ${m}`));
    report.warnings.forEach(m => console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${m}`));
    report.failures.forEach(m => console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${m}`));
  }
  if (!report.ok && !args.includes('--no-exit')) process.exitCode = 1;
  return report;
}

/** @param {string[]} args */
export async function handleAppStore(args) {
  const isJson = args.includes('--json');
  const noExit = args.includes('--no-exit');
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  if (args.includes('--install-playbook')) {
    const res = installUpstreamPlaybook();
    console.log(isJson ? JSON.stringify(res, null, 2) : (res.installed ? `  ✔ Playbook installed at ${res.path}` : `  ✖ Failed: ${res.reason}`));
    if (!res.installed && !noExit) process.exitCode = 1;
    return res;
  }
  if (args.includes('--init-readiness')) {
    const res = initReadinessTemplate(targetDir, { force: args.includes('--force') });
    console.log(isJson ? JSON.stringify(res, null, 2) : `  Readiness template (${res.created ? 'created' : 'exists'}): ${res.path}`);
    return res;
  }
  const report = auditAppStoreCompliance(targetDir, { deep: args.includes('--deep') });
  if (isJson) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`\n${c.bold}${c.gold}📱 ISS-ENTERPRISE APP STORE & PLAY STORE COMPLIANCE${c.reset}`);
    report.passed.forEach(m => console.log(`  \x1b[32m✔ [OK]\x1b[0m ${m}`));
    report.warnings.forEach(m => console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${m}`));
    report.failures.forEach(m => console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${m}`));
  }
  if (!report.ok && !noExit) process.exitCode = 1;
  return report;
}

/** @param {string[]} args */
export async function handleAutoUpdate(args) {
  const srcArg = args.find(a => a.startsWith('--source='));
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const res = checkAndAutoUpdate(targetDir, { checkOnly: args.includes('--check'), force: args.includes('--force'), source: srcArg ? srcArg.slice('--source='.length) : undefined });
  if (args.includes('--json')) console.log(JSON.stringify(res, null, 2));
  else console.log(`\n🔄 Status: ${res.status} (${res.framework} v${res.currentVersion}${res.upstreamVersion ? ` -> v${res.upstreamVersion}` : ''})`);
  if (res.status === 'blocked' || res.status === 'rollback') process.exitCode = 1;
  return res;
}

/** @param {string[]} [args] */
export function handleCommitCheck(args = []) {
  const localGuard = path.join(process.cwd(), '.agents', 'hooks', 'git-commit-guard.js');
  const bundledGuard = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.agents/hooks/git-commit-guard.js');
  try {
    execFileSync(process.execPath, [fs.existsSync(localGuard) ? localGuard : bundledGuard, ...(args.length > 0 ? args : ['--test'])], { stdio: 'inherit', cwd: process.cwd() });
  } catch { /* fallback: git-commit-guard exited non-zero */ process.exitCode = 1; }
}
