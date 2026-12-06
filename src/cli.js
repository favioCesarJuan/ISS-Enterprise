/**
 * ==============================================================================
 * ⚔️ ISS-ENTERPRISE: CLI INTERFACE & INTERACTIVE TACTICAL WIZARD
 * ==============================================================================
 * Dispatches core governance commands (`inspect`, `init`, `apply`, `doctor`,
 * `help`) and delegates specialized subcommands to `./cli-handlers.js`.
 * ==============================================================================
 */

import path from 'node:path';
import readline from 'node:readline';
import { detectProject } from './detector.js';
import { getTailoredQuestions, investigateCustomChoice } from './advisor.js';
import { detectAvailableFleet, allocateCrewToFleet } from './fleet-manager.js';
import { recommendSkillsForArchetype } from './skill-engine.js';
import { configureIndispensableTriad } from './mcp-engine.js';
import { generateGovernanceArchitectureWithReport } from './generator.js';
import { runGovernanceAudit, printAuditReport } from './auditor.js';
import { resolveTheme, printCrewThemeNotice, getHookLabel, getZoneName } from './themes.js';
import {
  c, printBanner, promptUser, handleNew, handleSkills, handleMcps, handleFleet,
  handleUpdate, handleAutoUpdate, handleAdvise, handleSpec, handleLegal,
  handleAppStore, handleCommitCheck, handleTheme
} from './cli-handlers.js';

/**
 * Main CLI runner entrypoint.
 * @param {string[]} args
 */
export async function runCLI(args = []) {
  const command = args[0] || 'help';
  const rest = args.slice(1);
  /** @type {Record<string, () => Promise<any> | void>} */
  const dispatch = {
    inspect: () => handleInspect(rest),
    apply: () => handleEngage(rest),
    engage: () => handleEngage(rest),
    arm: () => handleEngage(rest),
    doctor: () => handleDoctor(rest),
    audit: () => handleDoctor(rest),
    init: () => handleInit(rest),
    new: () => handleNew(rest),
    skills: () => handleSkills(rest),
    mcps: () => handleMcps(rest),
    fleet: () => handleFleet(rest),
    update: () => handleUpdate(rest),
    'auto-update': () => handleAutoUpdate(rest),
    advise: () => handleAdvise(rest),
    advisor: () => handleAdvise(rest),
    spec: () => handleSpec(rest),
    legal: () => handleLegal(rest),
    compliance: () => handleLegal(rest),
    'app-store': () => handleAppStore(rest),
    appstore: () => handleAppStore(rest),
    'store-check': () => handleAppStore(rest),
    'commit-check': () => handleCommitCheck(rest),
    commit: () => handleCommitCheck(rest),
    theme: () => handleTheme(rest),
    help: () => handleHelp(),
    '--help': () => handleHelp(),
    '-h': () => handleHelp()
  };
  await (dispatch[command] || handleHelp)();
}

/** @param {string[]} args */
async function handleInspect(args) {
  const targetDir = args.find(a => !a.startsWith('-')) || process.cwd();
  const profile = detectProject(targetDir);
  const fleet = detectAvailableFleet();
  const recommendedSkills = recommendSkillsForArchetype(profile.archetype, profile.techStack);
  const triadPlan = configureIndispensableTriad({ preferredModel: fleet.detectedProviders[0] || 'gemini', techStack: profile.techStack });
  if (args.includes('--json')) { console.log(JSON.stringify({ profile, fleet, recommendedSkills, triadPlan }, null, 2)); return; }

  printBanner();
  console.log(`${c.bold}🛰️  PROJECT ANALYSIS:${c.reset} ${c.cyan}${path.resolve(targetDir)}${c.reset}`);
  console.log(`${c.bold}Archetype:${c.reset}     ${c.gold}${profile.archetype}${c.reset}`);
  console.log(`${c.bold}Summary:${c.reset}       ${profile.summary}`);
  console.log(`${c.bold}Styling Mode:${c.reset}  ${c.magenta}${profile.stylingStrategy}${c.reset}`);
  if (Array.isArray(profile.mobileTargets) && profile.mobileTargets.length > 0) console.log(`${c.bold}Mobile Targets:${c.reset} ${c.cyan}${profile.mobileTargets.join(', ')}${c.reset}`);
  console.log(`\n${c.bold}📦 Detected Technologies:${c.reset}`);
  for (const item of profile.techInventory || []) console.log(`  - ${c.cyan}${item.id}${c.reset} [${item.status.toUpperCase()}] (${Math.round(item.confidence * 100)}%) — scopes: ${item.scopes.join(', ')}`);
  console.log(`\n${c.bold}🛡️  Recommended Skills:${c.reset}`);
  recommendedSkills.forEach(s => console.log(`  - ${c.green}${s}${c.reset}`));
  console.log(`\n${c.bold}🔌 MCP Triad:${c.reset} context7, codebase-memory-mcp, github\n`);
}

/** @param {import('../types/index.d.ts').ProjectProfile} profile @param {import('../types/index.d.ts').AdvisorAnswers} answers @param {string} theme */
function applyAutoInitDefaults(profile, answers, theme) {
  console.log(`${c.yellow}[AUTOMATED MODE]: Adopting defaults for ${profile.archetype}...${c.reset}`);
  answers.project_domain = profile.archetype === 'DATA_PIPELINE_RAG' ? 'Datos / Scraping / IA / Pipeline RAG' : 'General Software';
  answers.project_summary = profile.summary || 'Modular application';
  answers.domain_invariants = 'KISS simplicity, explicit recoverable failure handling, minimal dependencies';
  answers.project_non_goals = 'Avoid speculative abstractions outside core scope';
  answers.architecture_pattern = 'Hexagonal / Modular Clean';
  answers.file_distribution = profile.techStack?.hasTurbo ? 'Monorepo Packages' : 'Modular Standard';
  answers.styling_strategy = profile.stylingStrategy;
  answers.coding_styles = profile.techStack?.hasPython ? 'Ruff + Black + MyPy' : profile.techStack?.hasGo ? 'Golangci-lint + Go Fmt' : profile.techStack?.hasRust ? 'Cargo Clippy + Cargo Fmt' : profile.techStack?.hasBiome ? 'Biome' : 'ESLint + Prettier + Strict TS';
  answers.shield_rigidity = 'Standard';
  answers.crew_flavor = theme === 'local' ? 'Local Privado' : theme === 'naval' ? 'Naval (Opcional, Dominio Público)' : 'Estándar (Funcional)';
}

/** @param {readline.Interface} rl @param {import('../types/index.d.ts').AdvisorQuestion[]} questions @param {import('../types/index.d.ts').AdvisorAnswers} answers */
async function runInteractiveInterview(rl, questions, answers) {
  for (const q of questions) {
    console.log(`\n${c.bold}${q.title}${c.reset}`);
    if (q.type === 'text') {
      const textInput = await promptUser(rl, `${c.yellow}[Enter = ${q.defaultValue}]: ${c.reset}`);
      answers[q.id] = textInput.trim() || q.defaultValue;
      continue;
    }
    q.options.forEach((opt, idx) => console.log(`  ${c.cyan}[${idx + 1}]${c.reset} ${opt}`));
    const choice = await promptUser(rl, `\n${c.yellow}Selecciona una opción [1-${q.options.length}]: ${c.reset}`);
    const parsedIdx = parseInt(choice.trim(), 10) - 1;
    if (parsedIdx >= 0 && parsedIdx < q.options.length && !q.options[parsedIdx].includes('[Otra / Personalizada]')) {
      answers[q.id] = q.options[parsedIdx];
      continue;
    }
    const rawCustom = parsedIdx >= 0 && parsedIdx < q.options.length ? await promptUser(rl, `${c.magenta}Especifica tu opción personalizada: ${c.reset}`) : choice.trim();
    if (!rawCustom) { answers[q.id] = q.options[0]; continue; }
    const inv = investigateCustomChoice(q.id, rawCustom);
    console.log(`${c.green}⚡ [INVESTIGACIÓN AUTÓNOMA]:${c.reset} ${inv.recommendation}`);
    answers[q.id] = `CUSTOM: ${rawCustom}`;
    answers[`${q.id}_investigation`] = inv;
  }
}

/** @param {string[]} args */
async function handleInit(args) {
  const autoYes = args.includes('--yes') || args.includes('-y');
  const isDryRun = args.includes('--dry-run');
  const isForce = args.includes('--force') || args.includes('--reconfigure');
  const theme = resolveTheme(args);
  const dir = path.resolve(args.find(a => !a.startsWith('-')) || process.cwd());
  printBanner();
  if (isDryRun) console.log(`${getHookLabel('sim')} ${c.yellow}[DRY RUN MODE] ${getZoneName('simBay', { rootDir: dir })}${c.reset}`);
  const profile = detectProject(dir);
  /** @type {import('../types/index.d.ts').AdvisorAnswers} */
  const answers = { archetype: profile.archetype, summary: profile.summary, techStack: profile.techStack, techInventory: profile.techInventory, stylingStrategy: profile.stylingStrategy };
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (autoYes) applyAutoInitDefaults(profile, answers, theme);
    else await runInteractiveInterview(rl, getTailoredQuestions(profile), answers);

    if (Array.isArray(answers.techInventory) && !autoYes) {
      const depMatch = String(answers.stack_confirmation || 'confirm-all').toLowerCase().match(/deprecated\s*:\s*([a-z0-9_,\s-]+)/i);
      const deprecated = new Set((depMatch ? depMatch[1].split(/[\s,]+/) : []).filter(Boolean));
      answers.techInventory = answers.techInventory.map(item => ({ ...item, status: deprecated.has(item.id.toLowerCase()) ? 'deprecated' : 'confirmed', confidence: deprecated.has(item.id.toLowerCase()) ? 0 : 1.0 }));
    }
    const flavor = answers.crew_flavor || '';
    const effectiveTheme = /local|privado/i.test(flavor) ? 'local' : /naval|marit/i.test(flavor) ? 'naval' : theme;
    const fleetProfile = detectAvailableFleet();
    const genReport = generateGovernanceArchitectureWithReport(dir, answers, allocateCrewToFleet(fleetProfile.detectedProviders), configureIndispensableTriad({ preferredModel: fleetProfile.detectedProviders[0] || 'gemini', techStack: profile.techStack }), {
      dryRun: isDryRun, theme: effectiveTheme, force: isForce, interviewCompleted: !autoYes, createInitialSpec: args.includes('--init-spec') || (!autoYes && profile.archetype === 'GREENFIELD_EMPTY')
    });
    if (isDryRun) {
      console.log(`\n${getHookLabel('sim')} [DRY RUN RESULTS]: ${genReport.plan.length} planned entries (0 written).`);
      return genReport.files;
    }
    console.log(`\n${c.green}${c.bold}GOVERNANCE INSTALLED${c.reset} (${genReport.written.length} written in ${dir})`);
    printCrewThemeNotice(effectiveTheme, { rootDir: dir });
    return genReport.files;
  } finally { rl.close(); }
}

/** @param {string[]} args */
async function handleEngage(args) {
  const passArgs = ['--yes', args.find(a => !a.startsWith('-')) || process.cwd()];
  for (const flag of ['--dry-run', '--force', '--reconfigure', '--init-spec']) if (args.includes(flag)) passArgs.push(flag);
  const themeFlag = args.find(a => a.startsWith('--theme='));
  if (themeFlag) passArgs.push(themeFlag);
  await handleInit(passArgs);
}

/** @param {string[]} args */
async function handleDoctor(args) {
  const report = runGovernanceAudit(args.find(a => !a.startsWith('-')) || process.cwd(), {
    fast: args.includes('--fast'),
    strictUnverified: args.includes('--strict-unverified'),
    runSpecTests: args.includes('--run-spec-tests')
  });
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else printAuditReport(report);
  if (!report.ok && !args.includes('--no-exit')) process.exitCode = 1;
  return report;
}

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
  ${c.green}spec${c.reset} new|check|review|review-packet Create specs, verify drift & run 3-gate Cold Review
  ${c.green}update${c.reset} [dir] [--check]  Contract-checked updater with Quadruple Security Gate
  ${c.green}auto-update${c.reset} [dir]       Check and auto-apply verified updates on session start

${c.bold}4. COMPLIANCE & OBSERVABILITY:${c.reset}
  ${c.green}doctor${c.reset} [dir] [--json]   Governance health scorecard (0-100), hook maturity & drift audit
  ${c.green}legal${c.reset} [dir] [--json]    Audit GDPR fonts, COPPA, CAN-SPAM, DMCA & PII guardrails
  ${c.green}app-store${c.reset} [dir] [--deep] Audit iOS App Store & Google Play compliance readiness
  ${c.green}commit-check${c.reset} [args]     Validate Conventional Commits (--test | --message | --commit-msg)

${c.bold}OPTIONS:${c.reset}
  ${c.cyan}--yes, -y${c.reset} | ${c.cyan}--theme=standard|naval|local${c.reset} | ${c.cyan}--dry-run${c.reset} | ${c.cyan}--force${c.reset} | ${c.cyan}--fast${c.reset} | ${c.cyan}--run-tests${c.reset} | ${c.cyan}--llm${c.reset} | ${c.cyan}--json${c.reset}
`);
}
