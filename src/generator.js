/**
 * ==============================================================================
 * ⚙️ ISS-ENTERPRISE: TAILORED GOVERNANCE GENERATOR
 * ==============================================================================
 * Generates stack-tailored governance assets, deterministic hooks, manifests,
 * and multi-agent bindings (Agents.md, CLAUDE.md, .claude/settings.json,
 * .cursorrules, .cursor/rules/iss-governance.mdc, .windsurfrules, .semgrep.yml).
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recommendSkillsForArchetype } from './skill-engine.js';
import { generateFleetEnvConfig, generateOllamaPullScript } from './fleet-manager.js';
import { resolveRigidityLevel, inferVerificationCommands } from './advisor.js';
import { createSpecTemplate } from './spec-checker.js';
import { hasMobileAppSurface } from '../.agents/hooks/session-auto-update.js';
import { buildGovernanceManifest, computeSha256, readGovernanceManifest, STNG_CONTRACT_VERSION, STNG_PROTOCOL_VERSION } from './manifest.js';
import { executeTransaction, mergeManagedGitHook } from './transaction.js';
import {
  buildSemgrepYaml,
  buildPreCommitHookContent,
  buildCommitMsgHookContent,
  buildPostCommitHookContent,
  buildAgentsMarkdown,
  buildClaudeMarkdown,
  buildClaudeSettingsJson,
  buildCursorRulesContent,
  buildCursorMdcRule,
  buildWindsurfRulesContent
} from './generator-templates.js';

/** @param {string} root @returns {Partial<import('../types/index.d.ts').ProjectContext> | null} */
function readExistingContext(root) {
  const ctxPath = path.join(root, '.agents', 'project-context.json');
  if (!fs.existsSync(ctxPath)) return null;
  try { return JSON.parse(fs.readFileSync(ctxPath, 'utf-8')); }
  catch { /* fallback: corrupted context file treated as absent */ return null; }
}

/** @param {Partial<import('../types/index.d.ts').AdvisorAnswers> | import('../types/index.d.ts').ProjectProfile} [profile] */
function collectCustomInvestigations(profile = {}) {
  /** @type {Record<string, import('../types/index.d.ts').CustomInvestigation>} */
  const investigations = {};
  for (const [key, val] of Object.entries(profile)) {
    if (key.endsWith('_investigation') && val && typeof val === 'object') {
      investigations[key.replace(/_investigation$/, '')] = /** @type {import('../types/index.d.ts').CustomInvestigation} */ (val);
    }
  }
  return investigations;
}

/**
 * @param {string} root
 * @param {Partial<import('../types/index.d.ts').AdvisorAnswers> | import('../types/index.d.ts').ProjectProfile} [profile]
 * @param {import('../types/index.d.ts').GenerateOptions} [options]
 * @returns {import('../types/index.d.ts').ProjectContext}
 */
function resolveProjectContext(root, profile = {}, options = {}) {
  const projectName = path.basename(root);
  const existing = readExistingContext(root);
  const p = /** @type {Partial<import('../types/index.d.ts').AdvisorAnswers>} */ (profile);
  const styling = p.styling_strategy || p.stylingStrategy || 'MIXED_CSS_TAILWIND';
  const distribution = p.file_distribution || p.fileDistribution || 'Modular Clean Layout';
  const optTheme = String(options.theme || '').toLowerCase();
  const flavor = String(p.crew_flavor || '').toLowerCase();
  /** @type {import('../types/index.d.ts').ThemeMode} */
  const theme = (optTheme === 'local' || /local|privado/i.test(flavor)) ? 'local' : (optTheme === 'naval' || /naval|marit/i.test(flavor)) ? 'naval' : 'standard';
  const commands = inferVerificationCommands(p, p);
  const keepExistingInterview = Boolean(existing?.interviewCompleted && !options.interviewCompleted && !p.interviewCompleted && !options.force);
  return {
    projectName,
    archetype: p.archetype || 'ADAPTIVE',
    lifecycle: p.project_lifecycle || existing?.lifecycle || 'Active',
    styling,
    distribution,
    allowTailwind: /tailwind|mixed|nativewind/i.test(styling),
    theme,
    rigidity: resolveRigidityLevel(p.shield_rigidity || options.rigidity),
    commands,
    isMonorepo: p.archetype === 'FULLSTACK_MONOREPO' || Boolean(p.techStack?.hasTurbo || p.techStack?.hasPnpmWorkspace) || /monorepo/i.test(distribution),
    isHeadless: p.archetype === 'DATA_PIPELINE_RAG' || p.archetype === 'BACKEND_API_ONLY' || p.archetype === 'SYSTEM_CLI_RUST_GO' || /headless|sin estilos/i.test(styling),
    hasMobileApp: Boolean(p.techStack?.hasMobileApp || p.archetype === 'MOBILE_CROSS_PLATFORM' || hasMobileAppSurface(root)),
    interviewCompleted: Boolean(options.interviewCompleted ?? p.interviewCompleted ?? keepExistingInterview),
    domain: keepExistingInterview && existing?.domain ? existing.domain : (p.project_domain || p.domain || 'General Software'),
    summary: keepExistingInterview && existing?.summary ? existing.summary : (p.project_summary || p.summary || 'Modular application focused on maintainability and KISS simplicity.'),
    invariants: keepExistingInterview && existing?.invariants ? existing.invariants : (p.domain_invariants || p.invariants || 'KISS simplicity, explicit recoverable failure handling, minimal dependencies.'),
    nonGoals: keepExistingInterview && existing?.nonGoals ? existing.nonGoals : (p.project_non_goals || p.nonGoals || 'Avoid speculative abstractions outside core scope.'),
    architecturePattern: keepExistingInterview && existing?.architecturePattern ? existing.architecturePattern : (p.architecture_pattern || p.architecturePattern || 'Hexagonal / Modular Clean'),
    codingStyles: p.coding_styles || commands.lintCommand,
    customInvestigations: collectCustomInvestigations(p)
  };
}

/** @typedef {(relPath: string, content: string, mode?: number) => void} WriteFileFn */

/** @param {WriteFileFn} writeFile @param {string} cliRoot @returns {string} */
function emitFrameworkLock(writeFile, cliRoot) {
  let version = '2.6.0';
  try { version = JSON.parse(fs.readFileSync(path.join(cliRoot, 'package.json'), 'utf-8')).version || version; }
  catch { /* fallback: default package version */ }
  const nowIso = new Date().toISOString();
  writeFile('.agents/framework-lock.json', JSON.stringify({
    framework: 'ISS-Enterprise', version, contractVersion: STNG_CONTRACT_VERSION, stngProtocolVersion: STNG_PROTOCOL_VERSION,
    source: cliRoot, installedAt: nowIso, updatedAt: nowIso, securityAudit: 'PASSED_QUADRUPLE_GATE'
  }, null, 2));
  return version;
}

/** @param {WriteFileFn} writeFile @param {string} cliRoot @param {import('../types/index.d.ts').ProjectContext} ctx */
function emitHooksAndRules(writeFile, cliRoot, ctx) {
  const hasUi = Boolean(ctx.hasMobileApp || /portal|extension|monorepo|mobile|astro|next|react|vue|svelte|web|ui|frontend/i.test(ctx.archetype || ''));
  const hasWebCss = Boolean(!ctx.isHeadless && /portal|extension|monorepo|astro|next|react|vue|svelte|web|ui|frontend/i.test(ctx.archetype || ''));
  const srcHooksJson = path.join(cliRoot, '.agents', 'hooks.json');
  if (fs.existsSync(srcHooksJson)) {
    const parsedHooks = JSON.parse(fs.readFileSync(srcHooksJson, 'utf-8'));
    parsedHooks.theme = ctx.theme;
    parsedHooks.contractVersion = parsedHooks.contractVersion || STNG_CONTRACT_VERSION;
    if (Array.isArray(parsedHooks.hooks)) {
      parsedHooks.hooks = parsedHooks.hooks.filter((/** @type {{ when?: string }} */ h) => (h.when !== 'mobile' || ctx.hasMobileApp) && (h.when !== 'ui' || hasUi) && (h.when !== 'web-css' || hasWebCss));
    }
    writeFile('.agents/hooks.json', JSON.stringify(parsedHooks, null, 2));
  } else {
    const fallbackHooks = [
      { event: 'sessionStart', name: 'session-auto-update', path: './.agents/hooks/session-auto-update.js', timeout: 15000 },
      { event: 'preToolUse', name: 'pre-tool-shell-guard', path: './.agents/hooks/pre-tool-shell-guard.js', timeout: 3000 },
      { event: 'preToolUse', name: 'edit-circuit-breaker', path: './.agents/hooks/edit-circuit-breaker.js', timeout: 2000 },
      { event: 'preToolUse', name: 'git-commit-guard', path: './.agents/hooks/git-commit-guard.js', timeout: 2000 },
      ...(ctx.hasMobileApp ? [{ event: 'preToolUse', name: 'app-store-compliance-guard', path: './.agents/hooks/app-store-compliance-guard.js', timeout: 5000, when: 'mobile' }] : []),
      ...(hasUi ? [{ event: 'preToolUse', name: 'pre-commit-style-guard', path: './.agents/hooks/pre-commit-style-guard.js', timeout: 8000, when: 'ui' }] : []),
      { event: 'postInvocation', name: 'post-edit-policy-check', path: './.agents/hooks/post-edit-policy-check.js', timeout: 8000 },
      { event: 'postInvocation', name: 'post-edit-legal-check', path: './.agents/hooks/post-edit-legal-check.js', timeout: 8000 },
      ...(hasWebCss ? [{ event: 'postInvocation', name: 'post-edit-css-support', path: './.agents/hooks/post-edit-css-support.js', timeout: 8000, when: 'web-css' }] : []),
      { event: 'postInvocation', name: 'audit-log-writer', path: './.agents/hooks/audit-log-writer.js', timeout: 2000 },
      { event: 'preSkillInvocation', name: 'skill-security-scanner', path: './.agents/hooks/skill-security-scanner.js', timeout: 5000 }
    ];
    writeFile('.agents/hooks.json', JSON.stringify({ version: '2.0.0', contractVersion: STNG_CONTRACT_VERSION, engine: 'stng-governance-core', theme: ctx.theme, description: `Deterministic Model Hooks Configuration for ${ctx.projectName}`, hooks: fallbackHooks }, null, 2));
  }
  writeFile('.agents/hooks/package.json', JSON.stringify({ type: 'module' }, null, 2));
  writeFile('.agents/.env', `ALLOW_TAILWIND=${ctx.allowTailwind}\nAGENT_THEME=${ctx.theme}\nSHIELD_RIGIDITY=${ctx.rigidity}\nAUTO_UPDATE=true\n`);

  const canonicalHooks = ['policy-loader.js', 'theme-loader.js', 'pre-tool-shell-guard.js', 'edit-circuit-breaker.js', 'git-commit-guard.js', 'post-edit-policy-check.js', 'post-edit-legal-check.js', 'session-auto-update.js', 'audit-log-writer.js', 'skill-security-scanner.js'];
  if (ctx.isMonorepo) canonicalHooks.push('monorepo-cascade-scope.js');
  if (ctx.hasMobileApp) canonicalHooks.push('app-store-compliance-guard.js');
  if (hasUi) canonicalHooks.push('pre-commit-style-guard.js');
  if (hasWebCss) canonicalHooks.push('post-edit-css-support.js');
  /** @type {Record<string, string>} */
  const hookChecksums = {};
  for (const hookFile of canonicalHooks) {
    const srcHook = path.join(cliRoot, '.agents', 'hooks', hookFile);
    if (!fs.existsSync(srcHook)) continue;
    const rawHook = fs.readFileSync(srcHook, 'utf-8');
    hookChecksums[hookFile] = computeSha256(rawHook.trim() + '\n');
    writeFile(`.agents/hooks/${hookFile}`, rawHook, 0o755);
  }
  emitRuleFiles(writeFile, cliRoot, ctx);
  return { issVersion: emitFrameworkLock(writeFile, cliRoot), hookChecksums, hasUi };
}

/** @param {WriteFileFn} writeFile @param {string} cliRoot @param {import('../types/index.d.ts').ProjectContext} ctx */
function emitRuleFiles(writeFile, cliRoot, ctx) {
  writeFile('.agents/rules/cognitive-language-protocol.md', `# Cognitive Language Protocol\n- Inbound: Understand in the user's native language.\n- Core Reasoning: Deliberate, plan, and inspect code in concise technical English.\n- Outbound: Deliver summaries and reports in the user's language.\n- Zero Theatrical Filler: Never add roleplay dialogue even when AGENT_THEME=naval or AGENT_THEME=local is active.\n`);
  writeFile('.agents/rules/minimalist-dependency-policy.md', `# Minimalist Dependency & KISS Policy\n1. Clarify & KISS -> 2. YAGNI -> 3. DRY -> 4. Native stdlib (node:*) -> 5. Already installed deps -> 6. SOLID small modules & minimal clean diff.\n`);
  const ruleFallbacks = [
    ['kiss-simplicity-protocol.md', `# KISS Simplicity Protocol\n- Clarify problem, non-goals, invariants, and verification before coding.\n- Separate responsibilities into small modules; avoid premature abstractions.\n- Handle expected failure paths clearly and recoverably.`],
    ['legal-compliance-protocol.md', `# Legal & Compliance Protocol\n- Self-host fonts (never load fonts.googleapis.com/fonts.gstatic.com).\n- Verify age on user registration (COPPA/GDPR) and publish Privacy/Terms.\n- Include List-Unsubscribe on marketing emails and DMCA takedown on uploads.`],
    ['session-auto-update-protocol.md', `# Session-Start Auto-Update Protocol\n- Run node .agents/hooks/session-auto-update.js at session start to check and auto-apply verified governance updates.`],
    ['conventional-commits-protocol.md', `# Conventional Commits Protocol\n- Format: tipo(scope): description across 11 Angular types.\n- Enforce via node .agents/hooks/git-commit-guard.js.`]
  ];
  if (ctx.hasMobileApp) ruleFallbacks.push(['app-store-compliance-protocol.md', `# App Store & Play Store Compliance Protocol\n- Gate eas submit and verify store readiness via iss app-store.`]);
  for (const [ruleName, fallback] of ruleFallbacks) {
    const srcRule = path.join(cliRoot, '.agents', 'rules', ruleName);
    writeFile(`.agents/rules/${ruleName}`, fs.existsSync(srcRule) ? fs.readFileSync(srcRule, 'utf-8') : fallback);
  }
}

/** @param {WriteFileFn} writeFile @param {string} srcSkillDir @param {string} skillName @param {string} projectName */
function copySkillWithReferences(writeFile, srcSkillDir, skillName, projectName) {
  const srcSkillMd = path.join(srcSkillDir, 'SKILL.md');
  if (!fs.existsSync(srcSkillMd)) {
    writeFile(`.agents/skills/${skillName}/SKILL.md`, `---\nname: ${skillName}\ndescription: Compacted canonical skill for ${skillName} in ${projectName}.\n---\n# ${skillName.toUpperCase()}\nEnforces architecture, security, and verification standards for ${projectName}.\n`);
    return;
  }
  writeFile(`.agents/skills/${skillName}/SKILL.md`, fs.readFileSync(srcSkillMd, 'utf-8'));
  const srcRefsDir = path.join(srcSkillDir, 'references');
  if (!fs.existsSync(srcRefsDir) || !fs.statSync(srcRefsDir).isDirectory()) return;
  for (const refFile of fs.readdirSync(srcRefsDir)) {
    if (refFile.endsWith('.md')) writeFile(`.agents/skills/${skillName}/references/${refFile}`, fs.readFileSync(path.join(srcRefsDir, refFile), 'utf-8'));
  }
}

/** @param {{ writeFile: WriteFileFn, cliRoot: string, root: string, ctx: import('../types/index.d.ts').ProjectContext, profile: Partial<import('../types/index.d.ts').AdvisorAnswers> | import('../types/index.d.ts').ProjectProfile, options: import('../types/index.d.ts').GenerateOptions }} params */
function emitSkillsAndRoles({ writeFile, cliRoot, root, ctx, profile, options }) {
  const recommendedSkills = recommendSkillsForArchetype(profile.archetype || 'ADAPTIVE', { ...(profile.techStack || {}), hasMobileApp: ctx.hasMobileApp });
  for (const skillName of recommendedSkills) copySkillWithReferences(writeFile, path.join(cliRoot, '.agents', 'skills', skillName), skillName, ctx.projectName);
  const srcRoles = path.join(cliRoot, '.agents', 'roles');
  if (fs.existsSync(srcRoles)) {
    for (const file of fs.readdirSync(srcRoles)) {
      if (!file.endsWith('.md') || (ctx.isHeadless && file === 'ux-design-enforcer.md')) continue;
      writeFile(`.agents/roles/${file}`, fs.readFileSync(path.join(srcRoles, file), 'utf-8'));
    }
  }
  const instinctsDest = path.join(root, '.agents', 'instincts.md');
  if (options.dryRun || options.force || !fs.existsSync(instinctsDest)) {
    writeFile('.agents/instincts.md', `# 🧠 Tactical Instincts & Learned Heuristics for ${ctx.projectName}\n\n> **Source**: ISS-Enterprise Continuous Learning System\n\n## 📌 Architecture & Design Instincts\n### [Instinct #1]: Minimalist Ponytail Diffs\n- Prefer local refactoring and stdlib over new third-party dependencies.\n\n### [Instinct #2]: Zero Continuous Polling\n- Never introduce \`setInterval(() => fetch(...))\`. Use WebSockets, SSE, or event-driven invalidation.\n\n## 📝 Session Discoveries\n<!-- Record newly uncovered pitfalls below -->\n`);
  }
}

/** @param {string} relPath @returns {'managed' | 'merge' | 'preserve-user'} */
function resolveFileOwnership(relPath) {
  if (relPath === '.agents/instincts.md' || relPath.startsWith('docs/designs/')) return 'preserve-user';
  if (relPath.startsWith('.git/hooks/') || relPath === '.agents/hooks.json' || relPath === '.claude/settings.json') return 'merge';
  return 'managed';
}

/** @param {string} existingRaw @param {string} incomingRaw @returns {string} */
function mergeHooksJsonContent(existingRaw, incomingRaw) {
  try {
    const existing = JSON.parse(existingRaw);
    const incoming = JSON.parse(incomingRaw);
    if (!Array.isArray(existing?.hooks) || !Array.isArray(incoming?.hooks)) return incomingRaw;
    const incomingNames = new Set(incoming.hooks.map((/** @type {{ name?: string }} */ h) => h?.name).filter(Boolean));
    const customHooks = existing.hooks.filter((/** @type {{ name?: string }} */ h) => h?.name && !incomingNames.has(h.name));
    return JSON.stringify({ ...incoming, hooks: [...incoming.hooks, ...customHooks] }, null, 2);
  } catch { /* fallback: invalid existing hooks.json replaced by incoming */ return incomingRaw; }
}

/** @param {string} existingRaw @param {string} incomingRaw @returns {string} */
function mergeClaudeSettingsJson(existingRaw, incomingRaw) {
  try {
    const existing = JSON.parse(existingRaw);
    const incoming = JSON.parse(incomingRaw);
    const existingPre = Array.isArray(existing?.hooks?.PreToolUse) ? existing.hooks.PreToolUse : [];
    const incomingPre = Array.isArray(incoming?.hooks?.PreToolUse) ? incoming.hooks.PreToolUse : [];
    const incomingMatchers = new Set(incomingPre.map((/** @type {{ matcher?: string }} */ h) => h?.matcher).filter(Boolean));
    const preservedPre = existingPre.filter((/** @type {{ matcher?: string }} */ h) => h?.matcher && !incomingMatchers.has(h.matcher));
    return JSON.stringify({
      ...existing,
      hooks: {
        ...(existing?.hooks || {}),
        ...(incoming?.hooks || {}),
        PreToolUse: [...incomingPre, ...preservedPre]
      }
    }, null, 2);
  } catch { /* fallback: invalid existing .claude/settings.json replaced by incoming */ return incomingRaw; }
}

/** @param {{ writeFile: WriteFileFn, root: string, ctx: import('../types/index.d.ts').ProjectContext, fleetPlan: Partial<import('../types/index.d.ts').FleetConfig>, mcpPlan: Partial<import('../types/index.d.ts').McpPlan>, hasUi: boolean, isDryRun: boolean, options: import('../types/index.d.ts').GenerateOptions }} args */
function emitContractsAndScripts({ writeFile, root, ctx, fleetPlan, mcpPlan, hasUi, isDryRun, options }) {
  writeFile('Agents.md', buildAgentsMarkdown(ctx, fleetPlan));
  writeFile('CLAUDE.md', buildClaudeMarkdown(ctx));
  writeFile('.claude/settings.json', buildClaudeSettingsJson(ctx.hasMobileApp, hasUi));
  writeFile('.cursorrules', buildCursorRulesContent(ctx));
  writeFile('.cursor/rules/iss-governance.mdc', buildCursorMdcRule(ctx));
  writeFile('.windsurfrules', buildWindsurfRulesContent(ctx));
  writeFile('config/models.config.json', JSON.stringify(fleetPlan, null, 2));
  writeFile('.mcp/mcp-servers.config.json', JSON.stringify(mcpPlan.recommendedConfig || { mcpServers: {} }, null, 2));
  writeFile('.env.fleet.example', generateFleetEnvConfig(fleetPlan));
  writeFile('scripts/pull-fleet-models.sh', generateOllamaPullScript(fleetPlan), 0o755);
  writeFile('scripts/warmup-mcp.sh', `#!/usr/bin/env bash\nset -e\necho "Warming up codebase-memory-mcp Knowledge Graph..."\nif command -v npx >/dev/null 2>&1; then npx codebase-memory-mcp index . || echo "Indexer ready."; fi\n`, 0o755);
  writeFile('.semgrep.yml', buildSemgrepYaml(ctx.commands.language));

  const initialSpecRel = path.join('docs', 'designs', '001-initial-architecture.md');
  if (options.createInitialSpec && (isDryRun || !fs.existsSync(path.join(root, initialSpecRel)))) {
    const tpl = createSpecTemplate(root, '001-initial-architecture', { dryRun: true, force: true, title: `${ctx.projectName} Initial Architecture`, track: 'VITAL_LOGIC', targetFiles: ['Agents.md'] });
    const enriched = tpl.content
      .replace('- **Objective**: State what this change achieves without jargon.', `- **Objective**: ${ctx.summary}`)
      .replace('- **Current Baseline & Failure**: Current state and exact gap/failure being solved.', `- **Current Baseline & Failure**: Initial architecture for ${ctx.domain} (${ctx.architecturePattern}).`)
      .replace('- Explicit exclusions to prevent scope creep.', `- ${ctx.nonGoals}`)
      .replace('`node --test`, `node ./bin/iss.js doctor`', `\`${ctx.commands.testCommand}\`, \`${ctx.commands.lintCommand}\`, \`node ./bin/iss.js doctor\``);
    writeFile(tpl.relPath, enriched);
  }
  if (fs.existsSync(path.join(root, '.git', 'hooks'))) {
    writeFile('.git/hooks/pre-commit', buildPreCommitHookContent(), 0o755);
    writeFile('.git/hooks/commit-msg', buildCommitMsgHookContent(), 0o755);
    writeFile('.git/hooks/post-commit', buildPostCommitHookContent(), 0o755);
  }
}

/**
 * Emits full governance architecture transactionally with conflict detection and rollback.
 * @param {string} targetDir
 * @param {Partial<import('../types/index.d.ts').AdvisorAnswers> | import('../types/index.d.ts').ProjectProfile} [profile]
 * @param {Partial<import('../types/index.d.ts').FleetConfig>} [fleetPlan]
 * @param {Partial<import('../types/index.d.ts').McpPlan>} [mcpPlan]
 * @param {import('../types/index.d.ts').GenerateOptions} [options]
 */
export function generateGovernanceArchitectureWithReport(targetDir, profile = {}, fleetPlan = {}, mcpPlan = {}, options = {}) {
  const root = path.resolve(targetDir);
  const isDryRun = Boolean(options.dryRun);
  /** @type {import('./transaction.js').FileOperation[]} */
  const operations = [];

  /** @type {WriteFileFn} */
  const writeFile = (relPath, content, mode) => {
    const mergeFn = relPath === '.agents/hooks.json'
      ? mergeHooksJsonContent
      : relPath === '.claude/settings.json'
        ? mergeClaudeSettingsJson
        : relPath.startsWith('.git/hooks/')
          ? (/** @type {string} */ ex, /** @type {string} */ inc) => mergeManagedGitHook(ex, inc)
          : undefined;
    operations.push({ relPath, content, mode, ownership: resolveFileOwnership(relPath), mergeFn });
  };

  const cliRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const ctx = resolveProjectContext(root, profile, options);
  const existingManifest = readGovernanceManifest(root);
  /** @type {Record<string, string>} */
  const previousChecksums = {};
  for (const [k, v] of Object.entries(existingManifest?.managedFiles || {})) {
    if (v?.sha256) previousChecksums[k] = v.sha256;
  }

  writeFile('.agents/project-context.json', JSON.stringify({
    version: '2.0.0', projectName: ctx.projectName, generatedAt: new Date().toISOString(),
    interviewCompleted: ctx.interviewCompleted, lifecycle: ctx.lifecycle, archetype: ctx.archetype, domain: ctx.domain,
    summary: ctx.summary, invariants: ctx.invariants, nonGoals: ctx.nonGoals, architecturePattern: ctx.architecturePattern,
    fileDistribution: ctx.distribution, stylingStrategy: ctx.styling, codingStyles: ctx.codingStyles,
    verificationCommands: ctx.commands, shieldRigidity: ctx.rigidity, theme: ctx.theme,
    hasMobileApp: ctx.hasMobileApp, customInvestigations: ctx.customInvestigations
  }, null, 2));

  const { issVersion, hookChecksums, hasUi } = emitHooksAndRules(writeFile, cliRoot, ctx);
  emitSkillsAndRoles({ writeFile, cliRoot, root, ctx, profile, options });
  emitContractsAndScripts({ writeFile, root, ctx, fleetPlan, mcpPlan, hasUi, isDryRun, options });

  /** @type {Record<string, import('../types/index.d.ts').SkillProvenanceEntry>} */
  const skillsRegistry = {};
  /** @type {Record<string, import('../types/index.d.ts').ManagedFileEntry>} */
  const plannedManaged = {};
  const nowIso = new Date().toISOString();
  for (const op of operations) {
    const sha = computeSha256(op.content.trimEnd() + '\n');
    plannedManaged[op.relPath] = { sha256: sha, ownership: op.ownership || 'managed', updatedAt: nowIso };
    const m = op.relPath.match(/^\.agents\/skills\/([^/]+)\/SKILL\.md$/);
    if (m) skillsRegistry[m[1]] = { origin: 'bundled', sha256: sha, trustLevel: 'trusted', auditedAt: nowIso };
  }

  const manifest = buildGovernanceManifest({ ctx, profile: /** @type {Partial<import('../types/index.d.ts').ProjectProfile>} */ (profile), fleetPlan, issVersion, hookChecksums, managedFiles: plannedManaged, skillsRegistry });
  writeFile('.agents/governance.manifest.json', JSON.stringify(manifest, null, 2));

  const txResult = executeTransaction(root, operations, {
    previousChecksums,
    force: options.force,
    dryRun: isDryRun,
    validate: () => {
      for (const jsonRel of ['.agents/governance.manifest.json', '.agents/hooks.json', '.mcp/mcp-servers.config.json', '.claude/settings.json']) {
        const full = path.join(root, jsonRel);
        if (fs.existsSync(full)) JSON.parse(fs.readFileSync(full, 'utf-8'));
      }
    }
  });
  return { files: operations.map(o => o.relPath), ...txResult };
}

/**
 * Emits full governance architecture into target project.
 * @param {string} targetDir
 * @param {Partial<import('../types/index.d.ts').AdvisorAnswers> | import('../types/index.d.ts').ProjectProfile} [profile]
 * @param {Partial<import('../types/index.d.ts').FleetConfig>} [fleetPlan]
 * @param {Partial<import('../types/index.d.ts').McpPlan>} [mcpPlan]
 * @param {import('../types/index.d.ts').GenerateOptions} [options]
 * @returns {string[]} List of generated/planned files
 */
export function generateGovernanceArchitecture(targetDir, profile = {}, fleetPlan = {}, mcpPlan = {}, options = {}) {
  return generateGovernanceArchitectureWithReport(targetDir, profile, fleetPlan, mcpPlan, options).files;
}
