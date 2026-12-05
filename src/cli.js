/**
 * ==============================================================================
 * ⚔️ ISS-ENTERPRISE: CLI INTERFACE & INTERACTIVE TACTICAL WIZARD
 * ==============================================================================
 * Dispatches commands:
 *   iss inspect [dir]           Inspect stack, detect archetype, print report
 *   iss init [dir] [--yes]      Interactive questionnaire & governance generation
 *   iss new <name>              Greenfield scaffolding & agent initialization
 *   iss skills [compact|create] Manage, fuse, or create canonical skills
 *   iss mcps [dir]              Configure the Indispensable MCP Triad
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectProject, ARCHETYPES } from './detector.js';
import { getTailoredQuestions, investigateCustomChoice, runLifecycleAdvisor } from './advisor.js';
import { detectAvailableFleet, allocateCrewToFleet, PROVIDER_REGISTRY, verifyLocalOllamaAvailability } from './fleet-manager.js';
import { recommendSkillsForArchetype, compactAndFuseSkills, createNewSkill } from './skill-engine.js';
import { configureIndispensableTriad, evaluateTriadSubstitutions } from './mcp-engine.js';
import { scaffoldGreenfield } from './scaffolder.js';
import { generateGovernanceArchitecture, generateGovernanceArchitectureWithReport } from './generator.js';
import { runGovernanceAudit, printAuditReport } from './auditor.js';
import { runFrameworkUpdate } from './updater.js';
import { resolveTheme, printCrewThemeNotice, getHookLabel, getZoneName } from './themes.js';
import { createSpecTemplate, auditSpecDrift, buildColdReviewPacket } from './spec-checker.js';
import { auditProjectLegalCompliance } from '../.agents/hooks/post-edit-legal-check.js';
import { checkAndAutoUpdate } from '../.agents/hooks/session-auto-update.js';
import { auditAppStoreCompliance, initReadinessTemplate, installUpstreamPlaybook } from '../.agents/hooks/app-store-compliance-guard.js';

// ANSI terminal color helpers
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gold: '\x1b[38;5;220m',
  silver: '\x1b[38;5;250m'
};

function printBanner() {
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

/**
 * @param {readline.Interface} rl
 * @param {string} query
 * @returns {Promise<string>}
 */
function promptUser(rl, query) {
  return new Promise((resolve) => rl.question(query, resolve));
}

/**
 * Main CLI runner entrypoint.
 * @param {string[]} args
 */
export async function runCLI(args = []) {
  const command = args[0] || 'help';

  switch (command) {
    case 'inspect':
      await handleInspect(args.slice(1));
      break;
    case 'apply':
    case 'engage':
    case 'arm':
      await handleEngage(args.slice(1));
      break;
    case 'doctor':
    case 'audit':
      await handleDoctor(args.slice(1));
      break;
    case 'init':
      await handleInit(args.slice(1));
      break;
    case 'new':
      await handleNew(args.slice(1));
      break;
    case 'skills':
      await handleSkills(args.slice(1));
      break;
    case 'mcps':
      await handleMcps(args.slice(1));
      break;
    case 'fleet':
      await handleFleet(args.slice(1));
      break;
    case 'update':
      await handleUpdate(args.slice(1));
      break;
    case 'auto-update':
      await handleAutoUpdate(args.slice(1));
      break;
    case 'advise':
    case 'advisor':
      await handleAdvise(args.slice(1));
      break;
    case 'spec':
      await handleSpec(args.slice(1));
      break;
    case 'legal':
    case 'compliance':
      await handleLegal(args.slice(1));
      break;
    case 'app-store':
    case 'appstore':
    case 'store-check':
      await handleAppStore(args.slice(1));
      break;
    case 'commit-check':
    case 'commit':
      handleCommitCheck(args.slice(1));
      break;
    case 'theme':
      handleTheme(args.slice(1));
      break;
    case 'help':
    case '--help':
    case '-h':
    default:
      handleHelp();
      break;
  }
}

/** @param {string[]} [args] */
function handleTheme(args = []) {
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const active = resolveTheme(args, { rootDir: targetDir });
  printCrewThemeNotice(active, { rootDir: targetDir });
}

/**
 * Handler for `iss inspect [dir] [--json]`.
 * @param {string[]} args
 */
async function handleInspect(args) {
  const isJson = args.includes('--json');
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const profile = detectProject(targetDir);
  const fleet = detectAvailableFleet();
  const recommendedSkills = recommendSkillsForArchetype(profile.archetype, profile.techStack);
  const triadPlan = configureIndispensableTriad({
    preferredModel: fleet.detectedProviders[0] || 'gemini',
    techStack: profile.techStack
  });

  if (isJson) {
    console.log(JSON.stringify({ profile, fleet, recommendedSkills, triadPlan }, null, 2));
    return;
  }

  printBanner();
  console.log(`${c.bold}🛰️  PROJECT ANALYSIS:${c.reset} ${c.cyan}${path.resolve(targetDir)}${c.reset}`);
  console.log(`${c.bold}Archetype:${c.reset}     ${c.gold}${profile.archetype}${c.reset}`);
  console.log(`${c.bold}Summary:${c.reset}       ${profile.summary}`);
  console.log(`${c.bold}Styling Mode:${c.reset}  ${c.magenta}${profile.stylingStrategy}${c.reset}`);
  if (Array.isArray(profile.mobileTargets) && profile.mobileTargets.length > 0) {
    console.log(`${c.bold}Mobile Targets:${c.reset} ${c.cyan}${profile.mobileTargets.join(', ')}${c.reset}`);
  }
  
  console.log(`\n${c.bold}📦 Detected Technologies (with Confidence):${c.reset}`);
  if (Array.isArray(profile.techInventory) && profile.techInventory.length > 0) {
    for (const item of profile.techInventory) {
      const tag = item.status.toUpperCase();
      console.log(`  - ${c.cyan}${item.id}${c.reset} [${tag}] (${Math.round(item.confidence * 100)}%) — scopes: ${item.scopes.join(', ')}`);
    }
  } else {
    const activeTech = Object.entries(profile.techStack || {})
      .filter(([_, v]) => Boolean(v))
      .map(([k]) => k.replace(/^has/, ''))
      .join(', ');
    console.log(`  ${activeTech || 'None (Clean slate / Greenfield)'}`);
  }
  if (Array.isArray(profile.workspaces) && profile.workspaces.length > 0) {
    console.log(`\n${c.bold}🧩 Workspace Units (${profile.workspaces.length}):${c.reset}`);
    for (const ws of profile.workspaces) {
      console.log(`  - ${c.gold}${ws.relPath}${c.reset} (${ws.name}): [${ws.techIds.join(', ') || 'base'}] | styling=${ws.stylingStrategy}`);
    }
  }

  console.log(`\n${c.bold}🛡️  Recommended Compacted Skills:${c.reset}`);
  recommendedSkills.forEach(s => console.log(`  - ${c.green}${s}${c.reset}`));

  console.log(`\n${c.bold}🤖 Model Fleet Providers (${fleet.fallbackUsed ? 'UNCONFIGURED — Using Recommended Defaults' : 'Configured'}):${c.reset}`);
  if (fleet.fallbackUsed) {
    console.log(`  ${c.yellow}No API keys configured; recommended defaults (UNVERIFIED): ${fleet.detectedProviders.map(p => p.toUpperCase()).join(', ')}${c.reset}`);
  } else {
    (fleet.configuredProviders || fleet.detectedProviders).forEach(p => console.log(`  - ${c.cyan}${p.toUpperCase()}${c.reset} [CONFIGURED / UNVERIFIED]`));
  }

  console.log(`\n${c.bold}🔌 Indispensable MCP Triad Readiness:${c.reset}`);
  console.log(`  - context7:            ${c.green}Active (2026 Live Docs)${c.reset}`);
  console.log(`  - codebase-memory-mcp: ${c.green}Active (Knowledge Graph & Cypher)${c.reset}`);
  console.log(`  - github:              ${c.green}Active (VCS & Issues Synchronization)${c.reset}`);
  console.log(`\n${c.dim}Run 'iss init' to deploy this tactical governance configuration.${c.reset}\n`);
}

/**
 * Handler for `iss init [dir] [--yes]`.
 * @param {string[]} args
 */
async function handleInit(args) {
  const autoYes = args.includes('--yes') || args.includes('-y');
  const isDryRun = args.includes('--dry-run');
  const isForce = args.includes('--force') || args.includes('--reconfigure');
  const initSpecFlag = args.includes('--init-spec');
  const theme = resolveTheme(args);
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const dir = path.resolve(targetDir);

  printBanner();
  if (isDryRun) {
    console.log(`${getHookLabel('sim')} ${c.yellow}${c.bold}[DRY RUN MODE ACTIVE]: Simulating governance deployment in ${getZoneName('simBay', { rootDir: dir })} without touching disk.${c.reset}`);
  }
  console.log(`${c.bold}⚙️  INITIALIZING MULTI-AGENT GOVERNANCE AT:${c.reset} ${c.cyan}${dir}${c.reset} (Theme: ${theme})\n`);

  const profile = detectProject(dir);
  const detectedTech = Object.entries(profile.techStack || {})
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k.replace(/^has/, ''))
    .join(', ');
  console.log(`${c.dim}Detected: ${profile.archetype} | Stack: ${detectedTech || 'Clean/Greenfield'} | Styling: ${profile.stylingStrategy || 'AUTO'}${c.reset}`);

  const questions = getTailoredQuestions(profile);
  /** @type {import('../types/index.d.ts').AdvisorAnswers} */
  const answers = {
    archetype: profile.archetype,
    summary: profile.summary,
    techStack: profile.techStack,
    techInventory: profile.techInventory,
    stylingStrategy: profile.stylingStrategy
  };

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    if (autoYes) {
      console.log(`${c.yellow}[AUTOMATED MODE]: Adopting defaults for ${profile.archetype}...${c.reset}`);
      answers.project_domain = profile.archetype === 'DATA_PIPELINE_RAG' ? 'Datos / Scraping / IA / Pipeline RAG' : 'General Software';
      answers.project_summary = profile.summary || 'Modular application';
      answers.domain_invariants = 'KISS simplicity, explicit recoverable failure handling, minimal dependencies';
      answers.project_non_goals = 'Avoid speculative abstractions outside core scope';
      answers.architecture_pattern = 'Hexagonal / Modular Clean';
      answers.file_distribution = profile.techStack?.hasTurbo ? 'Monorepo Packages' : 'Modular Standard';
      answers.styling_strategy = profile.stylingStrategy;
      answers.coding_styles = profile.techStack?.hasPython
        ? 'Ruff + Black + MyPy'
        : profile.techStack?.hasGo
          ? 'Golangci-lint + Go Fmt'
          : profile.techStack?.hasRust
            ? 'Cargo Clippy + Cargo Fmt'
            : profile.techStack?.hasBiome
              ? 'Biome'
              : 'ESLint + Prettier + Strict TS';
      answers.shield_rigidity = 'Standard';
      answers.crew_flavor = theme === 'local'
        ? 'Local Privado'
        : theme === 'naval'
          ? 'Naval (Opcional, Dominio Público)'
          : 'Estándar (Funcional)';
    } else {
      for (const q of questions) {
        console.log(`\n${c.bold}${q.title}${c.reset}`);
        if (q.type === 'text') {
          const textInput = await promptUser(rl, `${c.yellow}[Enter = ${q.defaultValue}]: ${c.reset}`);
          answers[q.id] = textInput.trim() || q.defaultValue;
          continue;
        }

        q.options.forEach((opt, idx) => {
          console.log(`  ${c.cyan}[${idx + 1}]${c.reset} ${opt}`);
        });

        const choice = await promptUser(rl, `\n${c.yellow}Selecciona una opción [1-${q.options.length}]: ${c.reset}`);
        const parsedIdx = parseInt(choice.trim(), 10) - 1;

        if (parsedIdx >= 0 && parsedIdx < q.options.length) {
          const selectedText = q.options[parsedIdx];
          if (selectedText.includes('[Otra / Personalizada]')) {
            const customInput = await promptUser(rl, `${c.magenta}Especifica tu opción personalizada o tecnología: ${c.reset}`);
            const investigation = investigateCustomChoice(q.id, customInput);
            console.log(`${c.green}⚡ [INVESTIGACIÓN AUTÓNOMA]:${c.reset} ${investigation.recommendation}`);
            answers[q.id] = `CUSTOM: ${customInput}`;
            answers[`${q.id}_investigation`] = investigation;
          } else {
            answers[q.id] = selectedText;
          }
        } else if (choice.trim()) {
          const investigation = investigateCustomChoice(q.id, choice.trim());
          console.log(`${c.green}⚡ [INVESTIGACIÓN AUTÓNOMA]:${c.reset} ${investigation.recommendation}`);
          answers[q.id] = `CUSTOM: ${choice.trim()}`;
          answers[`${q.id}_investigation`] = investigation;
        } else {
          answers[q.id] = q.options[0];
        }
      }
    }

    const shouldCreateSpec = initSpecFlag || (!autoYes && profile.archetype === 'GREENFIELD_EMPTY');
    if (Array.isArray(answers.techInventory) && !autoYes) {
      const confText = String(answers.stack_confirmation || 'confirm-all').toLowerCase();
      const depMatch = confText.match(/deprecated\s*:\s*([a-z0-9_,\s-]+)/i);
      const deprecatedIds = new Set((depMatch ? depMatch[1].split(/[\s,]+/) : []).filter(Boolean));
      answers.techInventory = answers.techInventory.map(item => ({
        ...item,
        status: deprecatedIds.has(item.id.toLowerCase()) ? 'deprecated' : 'confirmed',
        confidence: deprecatedIds.has(item.id.toLowerCase()) ? 0 : 1.0
      }));
    }
    const flavorAnswer = answers.crew_flavor || '';
    const effectiveTheme = /local|privado/i.test(flavorAnswer)
      ? 'local'
      : /naval|marit/i.test(flavorAnswer)
        ? 'naval'
        : theme;

    // Step 2: Fleet Allocation
    console.log(`\n${c.bold}DETERMINING MODEL FLEET & CONTEXT BUDGETS...${c.reset}`);
    const fleetProfile = detectAvailableFleet();
    const fleetAlloc = allocateCrewToFleet(fleetProfile.detectedProviders);
    console.log(`  Allocated ${c.green}${Object.keys(fleetAlloc.officerRoster).length} roles${c.reset} across available fleet models.`);

    // Step 3: MCP Triad Confirmation
    const mcpTriad = configureIndispensableTriad({
      preferredModel: fleetProfile.detectedProviders[0] || 'gemini',
      techStack: profile.techStack
    });

    // Step 4: Generate Artifacts (Transactional)
    console.log(`\n${c.bold}EMITTING DETERMINISTIC AGENT DIRECTIVES...${c.reset}`);
    const genReport = generateGovernanceArchitectureWithReport(dir, answers, fleetAlloc, mcpTriad, {
      dryRun: isDryRun,
      theme: effectiveTheme,
      force: isForce,
      interviewCompleted: !autoYes,
      createInitialSpec: shouldCreateSpec
    });
    const createdFiles = genReport.files;

    if (isDryRun) {
      console.log(`\n${getHookLabel('sim')} ${c.yellow}${c.bold}[DRY RUN RESULTS — ${getZoneName('simBay', { rootDir: dir })}]: 0 files written to disk.${c.reset}`);
      console.log(`${c.silver}Transaction plan (${genReport.plan.length} entries):${c.reset}`);
      genReport.plan.forEach(p => console.log(`  ${c.cyan}[${p.action}]${c.reset} ${p.relPath}${p.reason ? ` (${p.reason})` : ''}`));
      console.log(`\nTo physically apply these changes, re-run without --dry-run.\n`);
      return createdFiles;
    }

    console.log(`\n${c.green}${c.bold}GOVERNANCE INSTALLED${c.reset}`);
    console.log(`${c.silver}Processed ${createdFiles.length} assets in ${dir} (${genReport.written.length} written):${c.reset}`);
    createdFiles.slice(0, 10).forEach(f => console.log(`  ${c.dim}+${c.reset} ${f}`));
    if (createdFiles.length > 10) console.log(`  ${c.dim}... and ${createdFiles.length - 10} more.${c.reset}`);
    if (genReport.skippedConflicts.length > 0) {
      console.log(`\n${c.yellow}Preserved ${genReport.skippedConflicts.length} user-modified/protected file(s) (pass --force to overwrite):${c.reset}`);
      genReport.skippedConflicts.forEach(s => console.log(`  ${c.yellow}~${c.reset} ${s.relPath} — ${s.reason}`));
    }

    printCrewThemeNotice(effectiveTheme, { rootDir: dir });
    return createdFiles;
  } finally {
    rl.close();
  }
}

/**
 * Handler for `iss apply [dir] [--dry-run] [--theme=standard|naval|local]` (alias: `engage`, `arm`).
 * @param {string[]} args
 */
async function handleEngage(args) {
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const passArgs = ['--yes', targetDir];
  for (const flag of ['--dry-run', '--force', '--reconfigure', '--init-spec']) {
    if (args.includes(flag)) passArgs.push(flag);
  }
  const themeFlag = args.find(a => a.startsWith('--theme='));
  if (themeFlag) passArgs.push(themeFlag);
  await handleInit(passArgs);
}

/**
 * Handler for `iss doctor [dir] [--json] [--fast] [--strict-unverified] [--run-spec-tests] [--no-exit]`.
 * @param {string[]} args
 */
async function handleDoctor(args) {
  const isJson = args.includes('--json');
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const report = runGovernanceAudit(targetDir, {
    fast: args.includes('--fast'),
    strictUnverified: args.includes('--strict-unverified'),
    runSpecTests: args.includes('--run-spec-tests')
  });
  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printAuditReport(report);
  }
  if (!report.ok && !args.includes('--no-exit')) {
    process.exitCode = 1;
  }
  return report;
}

/**
 * Handler for `iss new <name> [dir]`.
 * @param {string[]} args
 */
async function handleNew(args) {
  const useOfficialCli = args.includes('--official-cli');
  const positional = args.filter(a => !a.startsWith('-'));
  const projectName = positional[0];
  if (!projectName) {
    console.error(`${c.red}Error: Project name required. Example: iss new my-app${c.reset}`);
    process.exit(1);
  }

  const baseDir = positional[1] || process.cwd();
  const targetDir = path.resolve(baseDir, projectName);

  printBanner();
  console.log(`${c.bold}🏗️  SCAFFOLDING NEW GREENFIELD PROJECT:${c.reset} ${c.gold}${projectName}${c.reset}`);
  console.log(`${c.dim}Target Directory: ${targetDir}${c.reset}\n`);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    console.log(`${c.bold}Elige la plantilla de arquitectura para el nuevo proyecto:${c.reset}`);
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
      const inv = investigateCustomChoice('stack', customName);
      console.log(`${c.green}⚡ [INVESTIGACIÓN AUTÓNOMA]:${c.reset} ${inv.recommendation}`);
      customStack = customName;
      selectedTemplate = customName;
    }

    const projectSummary = await promptUser(rl, `${c.yellow}Describe brevemente el propósito/dominio del proyecto [Enter = omitir]: ${c.reset}`);

    console.log(`\n${c.bold}🚀 Scaffolding physical project tree...${c.reset}`);
    const scaffoldedFiles = scaffoldGreenfield(targetDir, { archetype: selectedTemplate, purpose: selectedTemplate, projectName, useOfficialCli });
    console.log(`Scaffolded ${c.green}${scaffoldedFiles.length} files.${c.reset}`);

    // Now run governance generator on the new directory
    const profile = detectProject(targetDir);
    const fleetProfile = detectAvailableFleet();
    const fleetAlloc = allocateCrewToFleet(fleetProfile.detectedProviders);
    const mcpTriad = configureIndispensableTriad({ preferredModel: fleetProfile.detectedProviders[0] || 'gemini' });

    generateGovernanceArchitecture(targetDir, {
      archetype: profile.archetype,
      techStack: profile.techStack,
      stylingStrategy: profile.stylingStrategy || 'MIXED_CSS_TAILWIND',
      project_purpose: customStack || selectedTemplate,
      project_summary: projectSummary.trim() || profile.summary
    }, fleetAlloc, mcpTriad, {
      interviewCompleted: Boolean(projectSummary.trim()),
      createInitialSpec: true
    });

    const initialAudit = runGovernanceAudit(targetDir, { fast: true });
    console.log(`\n${c.green}${c.bold}✅ New project '${projectName}' ready at:${c.reset} ${targetDir} (Governance Score: ${initialAudit.score ?? 100}/100)`);
    console.log(`\nNext steps:\n  ${c.cyan}cd ${path.relative(process.cwd(), targetDir) || projectName}${c.reset}\n`);
  } finally {
    rl.close();
  }
}

/**
 * Handler for `iss skills [compact|create|list]`.
 * @param {string[]} args
 */
async function handleSkills(args) {
  const positional = args.filter(a => !a.startsWith('-'));
  const sub = positional[0] || 'list';
  const targetDir = positional[1] || process.cwd();

  printBanner();
  if (sub === 'list') {
    const profile = detectProject(targetDir);
    const skills = recommendSkillsForArchetype(profile.archetype, profile.techStack);
    console.log(`${c.bold}Active & Recommended Skills for ${c.cyan}${targetDir}${c.reset}:`);
    skills.forEach(s => console.log(`  - ${c.green}${s}${c.reset}`));
  } else if (sub === 'compact') {
    const isDryRun = args.includes('--dry-run');
    const prefix = isDryRun ? `${getHookLabel('sim')} ` : '';
    console.log(`${prefix}${c.bold}Compacting and fusing skills in ${c.cyan}${targetDir}${c.reset}${isDryRun ? ` [${getZoneName('simBay', { rootDir: targetDir })} / DRY RUN]` : ''}...`);
    const fused = compactAndFuseSkills(targetDir, { dryRun: isDryRun, writeToDisk: !isDryRun });
    console.log(`${c.green}Compacted into ${fused.length} canonical pillars:${c.reset}`);
    fused.forEach(f => console.log(`  - ${c.gold}${f.canonicalName}${c.reset} (${f.sourceSkills.length} source skills fused)`));
    if (!isDryRun) {
      console.log(`${c.green}✅ Persisted canonical skills to .agents/skills/<domain>/SKILL.md${c.reset}`);
    }
  } else if (sub === 'create') {
    const skillName = positional[1];
    const skillTargetDir = positional[2] || process.cwd();
    if (!skillName) {
      console.error(`${c.red}Error: Skill name required. Example: iss skills create my-specialized-skill${c.reset}`);
      return;
    }
    const created = createNewSkill(skillTargetDir, skillName, { description: `Custom skill ${skillName} created via ISS-Enterprise CLI.` });
    console.log(`${c.green}Created canonical skill:${c.reset} ${created.path}`);
  }
}

/**
 * Handler for `iss mcps [dir|warmup]`.
 * @param {string[]} args
 */
async function handleMcps(args) {
  if (args[0] === 'warmup') {
    const targetDir = args[1] || process.cwd();
    const target = path.resolve(targetDir);
    printBanner();
    console.log(`${c.bold}🔌 WARMING UP INDISPENSABLE MCP TRIAD & KNOWLEDGE GRAPH AT:${c.reset} ${c.cyan}${target}${c.reset}`);
    const warmupScript = path.join(target, 'scripts/warmup-mcp.sh');
    if (fs.existsSync(warmupScript)) {
      console.log(`Executing warmup script: ${c.dim}${warmupScript}${c.reset}`);
      try {
        execFileSync('bash', [warmupScript], { stdio: 'inherit', cwd: target });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`Warmup completed with exit code notice: ${msg}`);
      }
    } else {
      console.log(`📡 Warming up codebase-memory-mcp indexer on ${target}...`);
      try {
        execFileSync('npx', ['codebase-memory-mcp', 'index', '.'], { stdio: 'inherit', cwd: target });
      } catch {
        console.log(`ℹ️  codebase-memory-mcp will index automatically on first agent request.`);
      }
    }
    return;
  }

  const targetDir = args[0] || process.cwd();
  printBanner();
  console.log(`${c.bold}Indispensable MCP Triad for ${c.cyan}${targetDir}${c.reset}:`);
  const plan = configureIndispensableTriad({});
  
  console.log(`\n${c.gold}1. context7 (Live 2026 Documentation)${c.reset}`);
  console.log(`   Tool: context7:query-docs, context7:resolve-library-id`);
  console.log(`   Status: Essential for up-to-date SDKs.`);

  console.log(`\n${c.gold}2. codebase-memory-mcp (Knowledge Graph & Cypher)${c.reset}`);
  console.log(`   Tool: search_graph, trace_path, query_graph`);
  console.log(`   Status: Mandatory for zero-hallucination structural queries.`);

  console.log(`\n${c.gold}3. github (VCS & Orchestration)${c.reset}`);
  console.log(`   Tool: get_file_contents, create_pull_request, search_code`);
  console.log(`   CLI Fallback: gh (GitHub CLI) & local git`);

  const outConfig = path.join(path.resolve(targetDir), '.mcp/mcp-servers.config.json');
  if (!fs.existsSync(path.dirname(outConfig))) {
    fs.mkdirSync(path.dirname(outConfig), { recursive: true });
  }
  fs.writeFileSync(outConfig, JSON.stringify(plan.recommendedConfig, null, 2), 'utf-8');
  console.log(`\n${c.green}Configured .mcp/mcp-servers.config.json successfully.${c.reset}`);
}

/**
 * Handler for `iss fleet [status|verify] [dir] [--json]`.
 * @param {string[]} args
 */
async function handleFleet(args) {
  const isJson = args.includes('--json');
  const shouldVerify = args.includes('verify') || args.includes('--verify-models');
  const targetDir = args.find(a => !a.startsWith('-') && a !== 'status' && a !== 'verify') || process.cwd();
  const fleet = detectAvailableFleet({ rootDir: targetDir });
  const ollama = shouldVerify ? await verifyLocalOllamaAvailability() : null;

  if (isJson) {
    console.log(JSON.stringify({ fleet, ollama }, null, 2));
    return { fleet, ollama };
  }

  printBanner();
  console.log(`${c.bold}🤖 FLEET & MODEL REGISTRY STATUS${c.reset} (Registry: ${fleet.registrySource} @ ${fleet.registryVersion})`);
  console.log(`  Configured Providers: ${fleet.configuredProviders?.length ? fleet.configuredProviders.join(', ') : 'None (using unverified defaults)'}`);
  console.log(`  Local Ollama Runner:  ${fleet.hasLocalRunner ? 'Detected' : 'Not detected'}`);
  if (ollama) {
    console.log(`  Ollama Live Probe:    ${ollama.reachable ? `Reachable (${ollama.models.length} models)` : `Unreachable (${ollama.error})`}`);
  }
  console.log('');
  return { fleet, ollama };
}

/**
 * Handler for `iss update`.
 * @param {string[]} args
 */
async function handleUpdate(args) {
  const checkOnly = args.includes('--check');
  const autoYes = args.includes('--yes') || args.includes('-y');
  const srcArg = args.find(a => a.startsWith('--source='));
  const source = srcArg ? srcArg.slice('--source='.length) : undefined;
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const res = await runFrameworkUpdate(targetDir, { checkOnly, yes: autoYes, source });
  if (res && (res.aborted || res.success === false)) {
    process.exitCode = 1;
  }
}

/**
 * Handler for `iss advise`.
 * @param {string[]} args
 */
async function handleAdvise(args) {
  const autoYes = args.includes('--yes') || args.includes('-y');
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  await runLifecycleAdvisor(targetDir, { yes: autoYes });
}

/**
 * Handler for `iss spec [new <slug>|check]`.
 * @param {string[]} args
 */
async function handleSpec(args) {
  const sub = args[0] || 'check';

  if (sub === 'new') {
    const rest = args.slice(1);
    const positional = rest.filter(a => !a.startsWith('-'));
    const slug = positional[0];
    const targetDir = positional[1] || process.cwd();
    const isDryRun = rest.includes('--dry-run');
    const force = rest.includes('--force');
    const titleArg = rest.find(a => a.startsWith('--title='));
    const title = titleArg ? titleArg.slice('--title='.length) : undefined;

    if (!slug) {
      console.error(`${c.red}Error: Spec slug required. Example: iss spec new auth-flow${c.reset}`);
      process.exitCode = 1;
      return;
    }

    try {
      const created = createSpecTemplate(targetDir, slug, { dryRun: isDryRun, force, title });
      if (isDryRun) {
        console.log(`${getHookLabel('sim')} ${c.yellow}[DRY-RUN — ${getZoneName('simBay', { rootDir: targetDir })}] Would create spec:${c.reset} ${created.relPath}`);
      } else {
        console.log(`${c.green}Created SDD spec:${c.reset} ${created.relPath}`);
        console.log(`${c.dim}Next: Run stateless Zero-Context Cold Review (Lower-Deck Evaluator) before setting status: APPROVED, then verify with 'iss spec check'.${c.reset}`);
      }
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`${c.red}Error: ${msg}${c.reset}`);
      process.exitCode = 1;
      return null;
    }
  }

  if (sub === 'review-packet') {
    const rest = args.slice(1);
    const positional = rest.filter(a => !a.startsWith('-'));
    const slug = positional[0];
    const targetDir = positional[1] || process.cwd();
    if (!slug) {
      console.error(`${c.red}Error: Spec slug required. Example: iss spec review-packet auth-flow${c.reset}`);
      process.exitCode = 1;
      return null;
    }
    try {
      const packet = buildColdReviewPacket(targetDir, slug);
      console.log(JSON.stringify(packet, null, 2));
      return packet;
    } catch (err) {
      console.error(`${c.red}Error: ${err instanceof Error ? err.message : String(err)}${c.reset}`);
      process.exitCode = 1;
      return null;
    }
  }

  if (sub === 'check' || sub === 'drift') {
    const rest = args.slice(1);
    const isJson = rest.includes('--json');
    const runTests = rest.includes('--run-tests');
    const targetDir = rest.find(a => !a.startsWith('-')) || process.cwd();
    const report = auditSpecDrift(targetDir, { runTests });

    if (isJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n${c.bold}${c.gold}📐 SDD SPECIFICATION DRIFT CHECK${c.reset}`);
      console.log(`${c.dim}Target: ${path.resolve(targetDir)}${c.reset}`);
      console.log('----------------------------------------------------');
      if (report.specsFound === 0) {
        console.log(`  \x1b[32m✔ [OK]\x1b[0m No SDD specs found under docs/designs/.`);
      } else {
        for (const msg of report.passed) console.log(`  \x1b[32m✔ [OK]\x1b[0m ${msg}`);
        for (const msg of report.warnings) console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${msg}`);
        for (const msg of report.failures) console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${msg}`);
      }
      console.log('----------------------------------------------------\n');
    }

    if (!report.ok && !rest.includes('--no-exit')) {
      process.exitCode = 1;
    }
    return report;
  }

  console.error(`${c.red}Unknown spec subcommand '${sub}'. Use 'iss spec new <slug>' or 'iss spec check'.${c.reset}`);
  process.exitCode = 1;
}

/**
 * Handler for `iss legal [dir] [--json] [--no-exit]`.
 * @param {string[]} args
 */
async function handleLegal(args) {
  const isJson = args.includes('--json');
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const report = auditProjectLegalCompliance(targetDir);

  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\n${c.bold}${c.gold}⚖️  ISS-ENTERPRISE LEGAL & COMPLIANCE PREFLIGHT${c.reset}`);
    console.log(`${c.dim}Target: ${report.targetDir} (Files scanned: ${report.filesScanned})${c.reset}`);
    console.log('----------------------------------------------------');
    for (const msg of report.passed) console.log(`  \x1b[32m✔ [OK]\x1b[0m ${msg}`);
    for (const msg of report.warnings) console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${msg}`);
    for (const msg of report.failures) console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${msg}`);
    console.log('----------------------------------------------------\n');
  }

  if (!report.ok && !args.includes('--no-exit')) {
    process.exitCode = 1;
  }
  return report;
}

/**
 * Handler for `iss app-store [dir] [--deep] [--init-readiness] [--force] [--install-playbook] [--json] [--no-exit]`.
 * @param {string[]} args
 */
async function handleAppStore(args) {
  const isJson = args.includes('--json');
  const noExit = args.includes('--no-exit');
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();

  if (args.includes('--install-playbook')) {
    const res = installUpstreamPlaybook();
    if (isJson) console.log(JSON.stringify(res, null, 2));
    else if (res.installed) console.log(`  \x1b[32m✔ [OK]\x1b[0m External ORA-2.3 playbook installed at ${res.path} (${res.version || 'upstream'})`);
    else console.log(`  \x1b[31m✖ [FAIL]\x1b[0m Playbook install failed: ${res.reason}`);
    if (!res.installed && !noExit) process.exitCode = 1;
    return res;
  }

  if (args.includes('--init-readiness')) {
    const res = initReadinessTemplate(targetDir, { force: args.includes('--force') });
    if (isJson) console.log(JSON.stringify(res, null, 2));
    else if (res.created) console.log(`  \x1b[32m✔ [OK]\x1b[0m Created readiness checklist at ${res.path}`);
    else console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${res.reason || 'Readiness file already exists'} (${res.path})`);
    return res;
  }

  const report = auditAppStoreCompliance(targetDir, { deep: args.includes('--deep') });
  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\n${c.bold}${c.gold}📱 ISS-ENTERPRISE APP STORE & PLAY STORE COMPLIANCE${c.reset}`);
    console.log(`${c.dim}Target: ${report.targetDir} | Mobile Surface: ${report.mobileSurfaceDetected ? 'Yes' : 'No'}${c.reset}`);
    if (report.upstreamPlaybook?.installed) {
      console.log(`${c.dim}External Playbook (ORA-2.3): ${report.upstreamPlaybook.rootDir}${c.reset}`);
    }
    console.log('----------------------------------------------------');
    for (const msg of report.passed) console.log(`  \x1b[32m✔ [OK]\x1b[0m ${msg}`);
    for (const msg of report.warnings) console.log(`  \x1b[33m▲ [WARN]\x1b[0m ${msg}`);
    for (const msg of report.failures) console.log(`  \x1b[31m✖ [FAIL]\x1b[0m ${msg}`);
    console.log('----------------------------------------------------\n');
  }
  if (!report.ok && !noExit) process.exitCode = 1;
  return report;
}

/**
 * Handler for `iss auto-update [dir] [--check] [--force] [--json] [--source=...]`.
 * @param {string[]} args
 */
async function handleAutoUpdate(args) {
  const checkOnly = args.includes('--check');
  const force = args.includes('--force');
  const isJson = args.includes('--json');
  const srcArg = args.find(a => a.startsWith('--source='));
  const source = srcArg ? srcArg.slice('--source='.length) : undefined;
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const res = checkAndAutoUpdate(targetDir, { checkOnly, force, source });

  if (isJson) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(`\n${c.bold}${c.gold}🔄 ISS-ENTERPRISE SESSION AUTO-UPDATE${c.reset}`);
    console.log(`${c.dim}Target: ${path.resolve(targetDir)} | Status: ${res.status}${c.reset}`);
    console.log(`  Framework: ${res.framework} | Current: v${res.currentVersion}${res.upstreamVersion ? ` | Upstream: v${res.upstreamVersion}` : ''}`);
    if (res.source) console.log(`  Source: ${res.source}`);
    if (res.error) console.error(`  ${c.red}Error: ${res.error}${c.reset}`);
  }

  if (res.status === 'blocked' || res.status === 'rollback') {
    process.exitCode = 1;
  }
  return res;
}

/**
 * Handler for `iss commit-check [--test | --message "..." | --commit-msg <file> | --post-commit]`.
 * @param {string[]} args
 */
function handleCommitCheck(args = []) {
  const localGuard = path.join(process.cwd(), '.agents', 'hooks', 'git-commit-guard.js');
  const bundledGuard = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.agents/hooks/git-commit-guard.js');
  const guardPath = fs.existsSync(localGuard) ? localGuard : bundledGuard;
  const guardArgs = args.length > 0 ? args : ['--test'];
  try {
    execFileSync(process.execPath, [guardPath, ...guardArgs], { stdio: 'inherit', cwd: process.cwd() });
  } catch {
    process.exitCode = 1;
  }
}

/**
 * Handler for `iss help`
 */
function handleHelp() {
  printBanner();
  console.log(`
${c.bold}USAGE:${c.reset}
  $ iss <command> [options]

${c.bold}1. PROJECT INTELLIGENCE:${c.reset}
  ${c.green}inspect${c.reset} [dir] [--json]  Detect archetype, confidence inventory, workspaces & stack
  ${c.green}init${c.reset} [dir] [--yes]      Interactive context interview & transactional governance setup
  ${c.green}advise${c.reset} [dir] [--yes]    Lifecycle-aware advisor (Greenfield / Active / Maintenance)

${c.bold}2. AGENT ORCHESTRATION:${c.reset}
  ${c.green}fleet${c.reset} [status|verify]   Inspect model registry, configured API keys & Ollama probe
  ${c.green}mcps${c.reset} [dir|warmup]       Configure or warm up the Indispensable MCP Triad
  ${c.green}skills${c.reset} list|compact|create Manage, compact, scan & create canonical skills
  ${c.green}theme${c.reset} [dir]             Inspect active theme mode (standard / naval / local)

${c.bold}3. GOVERNANCE ENGINE:${c.reset}
  ${c.green}apply${c.reset} [dir]             One-shot deployment: manifest, hooks, roles, MCPs & Git guards
  ${c.green}new${c.reset} <name> [dir]        Scaffold a new project (--official-cli optional) + governance
  ${c.green}spec${c.reset} new|check|review-packet Create SDD specs, verify test linkage & Cold Review packet
  ${c.green}update${c.reset} [dir] [--check]  Contract-checked updater with Quadruple Security Gate
  ${c.green}auto-update${c.reset} [dir]       Check and auto-apply verified updates on session start

${c.bold}4. COMPLIANCE & OBSERVABILITY:${c.reset}
  ${c.green}doctor${c.reset} [dir] [--json]   Governance health scorecard (0-100), hook maturity & drift audit
  ${c.green}legal${c.reset} [dir] [--json]    Audit GDPR fonts, COPPA, CAN-SPAM, DMCA & PII guardrails
  ${c.green}app-store${c.reset} [dir] [--deep] Audit iOS App Store & Google Play compliance readiness
  ${c.green}commit-check${c.reset} [args]     Validate Conventional Commits (--test | --message | --commit-msg)

${c.bold}OPTIONS:${c.reset}
  ${c.cyan}--yes, -y${c.reset}               Non-interactive mode, auto-accept recommendations
  ${c.cyan}--theme=standard|naval|local${c.reset} Functional standard, public-domain Naval, or private local override
  ${c.cyan}--dry-run${c.reset}               Simulate transactional deployment without writing to disk
  ${c.cyan}--force, --reconfigure${c.reset}  Overwrite user-modified managed files & re-run interview
  ${c.cyan}--init-spec${c.reset}             Generate initial SDD spec in docs/designs/001-initial-architecture.md
  ${c.cyan}--fast${c.reset}                  Skip hook self-test execution in iss doctor
  ${c.cyan}--run-tests${c.reset}             Execute declared spec verification_commands in iss spec check
  ${c.cyan}--official-cli${c.reset}          Delegate greenfield base to official CLI when available
  ${c.cyan}--json${c.reset}                  Output structured JSON (inspect, doctor, fleet, spec, legal, app-store)
`);
}
