/**
 * ==============================================================================
 * 📝 ISS-ENTERPRISE: GOVERNANCE TEMPLATES & MULTI-AGENT CONFIG BUILDERS
 * ==============================================================================
 * Pure template builders for Agents.md, CLAUDE.md, .claude/settings.json,
 * .cursorrules, .cursor/rules/iss-governance.mdc, .windsurfrules, .semgrep.yml,
 * and git hook entrypoints.
 * ==============================================================================
 */

/** @returns {string} */
function buildSemgrepJsYaml() {
  return `rules:
  - id: gov-prohibit-continuous-polling
    languages: [javascript, typescript]
    message: "[POLICY CHECK]: Continuous polling via setInterval is prohibited."
    severity: ERROR
    patterns:
      - pattern-either:
          - pattern: setInterval($FN, ...)
      - pattern-regex: (fetch|axios|http\\.get|https\\.get|request)\\s*\\(

  - id: gov-command-injection
    languages: [javascript, typescript]
    message: "[SECURITY GUARD]: Command injection risk detected in child_process.exec."
    severity: ERROR
    patterns:
      - pattern-either:
          - pattern: child_process.exec($CMD + $VAR, ...)
          - pattern: child_process.exec(\`\${$CMD}...\`, ...)
          - pattern: exec($CMD + $VAR, ...)
          - pattern: exec(\`\${$CMD}...\`, ...)

  - id: gov-legal-external-google-fonts
    languages: [javascript, typescript]
    message: "[LEGAL COMPLIANCE]: External Google Fonts URL detected (GDPR IP leakage risk). Self-host fonts via @fontsource or next/font/google."
    severity: ERROR
    paths:
      exclude:
        - test/**
        - tests/**
        - examples/**
        - .agents/hooks/post-edit-legal-check.js
    patterns:
      - pattern-regex: https?://fonts\\.(googleapis|gstatic)\\.com

  - id: gov-client-exposed-secret-env
    languages: [javascript, typescript]
    message: "[SECURITY GUARD]: Secret-class key exposed in client-prefixed env var (VITE_/NEXT_PUBLIC_/PUBLIC_)."
    severity: ERROR
    paths:
      exclude:
        - test/**
        - tests/**
        - examples/**
        - .agents/hooks/post-edit-policy-check.js
        - src/auditor.js
    patterns:
      - pattern-regex: (?i)\\b(?:VITE|NEXT_PUBLIC|PUBLIC)_[A-Z0-9_]*(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|STRIPE_SECRET|RESEND_API_KEY|SMTP_PASS)[A-Z0-9_]*\\b

  - id: gov-prod-sourcemaps-enabled
    languages: [javascript, typescript]
    message: "[SECURITY GUARD]: Production client source maps appear enabled."
    severity: WARNING
    paths:
      include:
        - "**/vite.config.*"
        - "**/next.config.*"
    patterns:
      - pattern-regex: \\b(?:productionBrowserSourceMaps|sourcemap)\\s*:\\s*true\\b
`;
}

/** @param {string} [language] @returns {string} */
export function buildSemgrepYaml(language = 'javascript') {
  if (language === 'python') {
    return `rules:
  - id: gov-python-shell-injection
    languages: [python]
    message: "[SECURITY GUARD]: Avoid shell=True or os.system with dynamic commands."
    severity: ERROR
    patterns:
      - pattern-either:
          - pattern: os.system(...)
          - pattern: subprocess.run(..., shell=True, ...)
          - pattern: subprocess.Popen(..., shell=True, ...)

  - id: gov-python-eval
    languages: [python]
    message: "[SECURITY GUARD]: Dynamic eval/exec execution is prohibited."
    severity: ERROR
    patterns:
      - pattern-either:
          - pattern: eval(...)
          - pattern: exec(...)
`;
  }
  if (language === 'go') {
    return `rules:\n  - id: gov-go-shell-exec\n    languages: [go]\n    message: "[SECURITY GUARD]: Avoid invoking shell wrappers (sh -c) via exec.Command."\n    severity: ERROR\n    pattern: exec.Command("sh", "-c", ...)\n`;
  }
  if (language === 'rust') {
    return `rules:\n  - id: gov-rust-shell-exec\n    languages: [rust]\n    message: "[SECURITY GUARD]: Audit Command::new(sh) invocations to prevent shell injection."\n    severity: WARNING\n    pattern: Command::new("sh")\n`;
  }
  return buildSemgrepJsYaml();
}

export function buildPreCommitHookContent() {
  return `#!/bin/sh
# ISS-Enterprise Git Pre-Commit Guardrail
node .agents/hooks/pre-tool-shell-guard.js --test || exit 1
STAGED_FILES=$(git diff --cached --name-only --diff-filter=ACMR 2>/dev/null)
if [ -n "$STAGED_FILES" ]; then
  echo "$STAGED_FILES" | while IFS= read -r file; do
    [ -z "$file" ] && continue
    node .agents/hooks/post-edit-policy-check.js "$file" || exit 1
    node .agents/hooks/post-edit-legal-check.js "$file" || exit 1
    if [ -f .agents/hooks/pre-commit-style-guard.js ]; then
      node .agents/hooks/pre-commit-style-guard.js "$file" || exit 1
    fi
  done || exit 1
else
  node .agents/hooks/post-edit-policy-check.js --test || exit 1
  node .agents/hooks/post-edit-legal-check.js --test || exit 1
  if [ -f .agents/hooks/pre-commit-style-guard.js ]; then
    node .agents/hooks/pre-commit-style-guard.js --test || exit 1
  fi
fi
if command -v semgrep >/dev/null 2>&1 && [ -f .semgrep.yml ]; then
  semgrep scan --config .semgrep.yml --error --disable-version-check --metrics=off . || exit 1
fi
if command -v skillspector >/dev/null 2>&1 && [ -d .agents/skills ]; then
  skillspector scan .agents/skills/ --min-score 85 || exit 1
fi
`;
}

export const buildCommitMsgHookContent = () => `#!/bin/sh\n# ISS-Enterprise Git Commit-Msg Guardrail (Conventional Commits)\nnode .agents/hooks/git-commit-guard.js --commit-msg "$1" || exit 1\n`;
export const buildPostCommitHookContent = () => `#!/bin/sh\n# ISS-Enterprise Git Post-Commit Daily Activity Logger\nnode .agents/hooks/git-commit-guard.js --post-commit || true\n`;

/**
 * @param {import('../types/index.d.ts').ProjectContext} ctx
 * @param {Partial<import('../types/index.d.ts').FleetConfig>} fleetPlan
 */
export function buildAgentsMarkdown(ctx, fleetPlan) {
  const useNavalAlias = ctx.theme === 'naval';
  const metaCritic = fleetPlan.officerRoster?.['Meta-Critic Evaluator'];
  const metaCriticModelLabel = metaCritic ? `${metaCritic.model || 'High-Reasoning'}${metaCritic.crossModel ? ' [cross-model]' : ''}` : 'High-Reasoning';
  const customTips = Object.entries(ctx.customInvestigations).map(([cat, inv]) => `- **${cat}**: ${inv.recommendation} (${JSON.stringify(inv.config || {})})`).join('\n');
  const localNote = ctx.theme === 'local' ? `\n> **Local Override**: Runtime hook labels and zones are resolved dynamically from an untracked local theme file (\`AGENT_THEME=local\`; private strings are never written into committed repo files).` : '';
  return `# Agents.md - Project: ${ctx.projectName}

> **Engine**: ISS-Enterprise Multi-Stack Governance & Scaffolding CLI  
> **Archetype**: ${ctx.archetype}  
> **Theme**: \`${ctx.theme}\` (\`AGENT_THEME=${ctx.theme}\`)  
> **Authority**: ${useNavalAlias ? 'Captain (Human User)' : 'Human / Product Owner'}  
> **Primary AI Orchestrator**: ${useNavalAlias ? 'First Officer' : 'Lead AI Orchestrator'}${localNote}

---

## 0. Project Context & Domain Invariants
- **Summary**: ${ctx.summary}
- **Domain**: ${ctx.domain}
- **Lifecycle**: ${ctx.lifecycle}
- **Architecture Pattern**: ${ctx.architecturePattern}
- **Critical Invariants**: ${ctx.invariants}
- **Explicit Non-Goals**: ${ctx.nonGoals}
- **Shield Rigidity**: \`${ctx.rigidity}\`
- **Verification Commands**: test=\`${ctx.commands.testCommand}\` | lint=\`${ctx.commands.lintCommand}\` | build=\`${ctx.commands.buildCommand}\`
${customTips ? `\n### Custom Technology Guidance\n${customTips}\n` : ''}
---

## 1. Governance Roles (Bridge & Lower Deck)

| Corporate Role | Naval Alias | Deck | Assigned Model | Focus Domain |
| :--- | :--- | :--- | :--- | :--- |
| **Human / Product Owner** | Captain | Bridge | Human Executive | Requirements, vision, sign-off |
| **Lead AI Orchestrator** | First Officer | Bridge | ${fleetPlan.officerRoster?.['Lead AI Orchestrator']?.model || 'High-Reasoning'} | Task coordination, subagent dispatch |
| **Systems & Logic Analyst** | Science & Logic Officer | Bridge | ${fleetPlan.officerRoster?.['Systems & Logic Analyst']?.model || 'High-Reasoning'} | Formal algorithms, state machines, DAG |
| **Architecture Lead** | Chief Engineer | Bridge | ${fleetPlan.officerRoster?.['Architecture Lead']?.model || 'High-Reasoning'} | Module boundaries, clean interfaces |
| **Security Guardrail** | Security Officer | Bridge | ${fleetPlan.officerRoster?.['Security Guardrail']?.model || 'High-Reasoning'} | Pre-tool shell/path guard, SAST, skill scan |
${ctx.isHeadless ? '' : `| **Design System & UX** | UX & Comms Officer | Bridge | ${fleetPlan.officerRoster?.['Design System & UX Enforcer']?.model || 'High-Reasoning'} | UI tokens, accessibility, ${ctx.styling} |\n`}| **Quality & Health Auditor** | Chief Medical Officer | Bridge | ${fleetPlan.officerRoster?.['Quality & Health Auditor']?.model || 'High-Reasoning'} | KISS, YAGNI, DRY, SOLID, policy hygiene, anti-polling |
| **Test Automation Runner** | Lower-Deck Runner | Lower Deck | ${fleetPlan.officerRoster?.['Test Automation Runner']?.model || 'Fast-Economy'} | Stateless tests & simulations in Sim Deck |
| **Meta-Critic Evaluator** | Lower-Deck Evaluator | Lower Deck | ${metaCriticModelLabel} | Zero-context 3-gate Cold Review (Paraphraser, Critic, Verifier) |

---

## 2. Cognitive Language, Simulation & Token Economy Protocol
- Inbound: Understand in the user's native language.
- Core Deliberation: Concise technical English for planning and code inspection.
- Outbound: Reply in the user's language.
- Simulations & Dry-Runs: Run isolated simulations, dry-runs, and automated tests inside \`Simulation Sandbox / Sim Deck\` contexts (\`.agents/hooks/theme-loader.js\`).
- **Zero Theatrical Filler**: Never emit roleplay dialogue (0 extra output tokens even when \`AGENT_THEME=naval\` or \`AGENT_THEME=local\`).

---

## 3. Styling & Quality Governance
- Styling: \`${ctx.styling}\`
- Enforcement: \`.agents/hooks/post-edit-policy-check.js\` & \`.agents/hooks/post-edit-legal-check.js\`
- Session Auto-Update: Run \`node .agents/hooks/session-auto-update.js\` at session start (\`sessionStart\` hook).

---

## 4. Folder Hierarchy
- **Selected Layout:** \`${ctx.distribution}\`
- **Placement Directive:** New components, services, and modules must follow this layout. Avoid ad-hoc top-level directories.
`;
}

/** @param {import('../types/index.d.ts').ProjectContext} ctx */
export function buildClaudeMarkdown(ctx) {
  const discoveryGate = ctx.interviewCompleted
    ? ''
    : `\n## AI Discovery Gate\nProject context has not yet been confirmed interactively (\`interviewCompleted: false\`). Before writing Vital Logic specs or domain code, ask the user 4-5 concise questions to confirm: (1) product goal & target user, (2) critical domain invariants, (3) explicit non-goals, and (4) real test/lint commands, then update \`.agents/project-context.json\`.\n`;
  return `# Claude Guidelines for ${ctx.projectName}

> Governed by **ISS-Enterprise** (Core: \`.agents/hooks/\`)  
> Archetype: **${ctx.archetype}** | Domain: **${ctx.domain}** | Theme: **\`${ctx.theme}\`**

## Project Context & Domain
- **Summary**: ${ctx.summary}
- **Architecture Pattern**: ${ctx.architecturePattern}
- **Critical Invariants**: ${ctx.invariants}
- **Explicit Non-Goals**: ${ctx.nonGoals}
- **Shield Rigidity**: \`${ctx.rigidity}\`
${discoveryGate}
## Critical Guardrails
1. **Security**: NEVER execute destructive commands (recursive root deletion, wildcards on root, piped remote shell scripts, or world-writable permissions).
2. **Quality & Policy**:
   - Enforce **KISS** (small cohesive modules, intent-revealing names, no premature abstractions, explicit recoverable failure handling).
   - BAN continuous HTTP polling (\`setInterval(() => fetch(...))\`). Use WebSockets, SSE, or event-driven revalidation.
   - Respect styling policy: **\`${ctx.styling}\`**. ${ctx.allowTailwind ? 'Tailwind utility classes and CSS modules are permitted.' : 'STRICT BAN on Tailwind/Nativewind classes; use native CSS3 & CSS Modules.'}
3. **Legal & Privacy Guardrails**:
   - Self-host fonts (\`@fontsource\` / \`next/font/google\`; never \`fonts.googleapis.com\`), verify age on signup (COPPA/GDPR), include \`List-Unsubscribe\` on marketing emails, document DMCA takedown on uploads, and never leak unmasked PII/health fields.${ctx.hasMobileApp ? `\n3b. **Mobile Store Compliance (iOS & Android)**:\n   - Before any \`eas submit\`, \`fastlane deliver\`, or App Store/Play Console submission: verify Apple account deletion, privacy nutrition labels, \`Info.plist\` usage strings, EAS Submit docs, and store readiness (\`node ./bin/iss.js app-store\`).` : ''}
4. **Architecture & File Placement**:
   - Follow structural hierarchy: **\`${ctx.distribution}\`**. Do not create arbitrary top-level folders.
5. **Conventional Commits & Daily Log**:
   - Format commits as \`tipo(scope): description\` across the 11 standard types (\`feat\`, \`fix\`, \`refactor\`, \`perf\`, \`test\`, \`docs\`, \`style\`, \`build\`, \`ci\`, \`chore\`, \`revert\`), avoiding vague or mixed-concern commits via \`.agents/hooks/git-commit-guard.js\`.

## Engineering Loop
0. **Session Start Auto-Update**: Run \`node .agents/hooks/session-auto-update.js\` (or \`iss auto-update\`) to check pending governance updates safely.
1. **Plan & Trace**: Read relevant codebase files and formulate an atomic plan.
2. **Cold Review (Vital Logic)**: Draft spec (\`iss spec new <slug>\`) and run \`iss spec review <slug>\` before coding.
3. **Test First**: Write or identify verification tests before mutating code.
4. **Implement**: Minimalist diff using native stdlib where possible.
5. **Verify**: Run tests and ensure all checks pass.
6. **Record**: Log non-obvious pitfalls in \`.agents/instincts.md\`.

## Primary Commands
- Run verification tests: \`${ctx.commands.testCommand}\`
- Run linter / static check: \`${ctx.commands.lintCommand}\`
- Run governance & security audit: \`node ./bin/iss.js doctor\`
- Check SDD spec drift / cold review: \`node ./bin/iss.js spec check\` | \`node ./bin/iss.js spec review <slug>\`
- Check pre-tool shell guard: \`node .agents/hooks/pre-tool-shell-guard.js --test\`
- Check post-edit policy: \`node .agents/hooks/post-edit-policy-check.js --test\`
- Check legal compliance: \`node .agents/hooks/post-edit-legal-check.js --test\`
- Check Conventional Commits guard: \`node .agents/hooks/git-commit-guard.js --test\`${ctx.hasMobileApp ? `\n- Audit App Store / Play Store compliance: \`node ./bin/iss.js app-store\`` : ''}
- Governance Roles: Inspect \`Agents.md\` | Memory: \`.agents/instincts.md\`
`;
}

/**
 * Builds native `.claude/settings.json` hook bindings for Claude Code PreToolUse interception.
 * @param {boolean} isMobile
 * @param {boolean} hasUi
 * @returns {string}
 */
export function buildClaudeSettingsJson(isMobile, hasUi) {
  const bashHooks = [
    { type: 'command', command: 'node .agents/hooks/pre-tool-shell-guard.js' },
    { type: 'command', command: 'node .agents/hooks/git-commit-guard.js' }
  ];
  if (isMobile) bashHooks.push({ type: 'command', command: 'node .agents/hooks/app-store-compliance-guard.js' });
  if (hasUi) bashHooks.push({ type: 'command', command: 'node .agents/hooks/pre-commit-style-guard.js' });
  return JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: bashHooks },
        {
          matcher: 'Write|Edit|MultiEdit',
          hooks: [
            { type: 'command', command: 'node .agents/hooks/pre-tool-shell-guard.js' },
            { type: 'command', command: 'node .agents/hooks/edit-circuit-breaker.js' }
          ]
        }
      ]
    }
  }, null, 2);
}

/** @param {import('../types/index.d.ts').ProjectContext} ctx */
export function buildCursorRulesContent(ctx) {
  return `# ISS-Enterprise Governance Rules for Cursor
# Project: ${ctx.projectName} | Archetype: ${ctx.archetype} | Domain: ${ctx.domain} | Theme: ${ctx.theme}

[GOVERNANCE & ROLES]
- Consult Agents.md and .agents/project-context.json for roles, invariants, and model budgets.
- Architecture: ${ctx.architecturePattern} | Rigidity: ${ctx.rigidity}.
- Zero Theatrical Filler: keep responses concise and strictly technical.

[SECURITY GUARDRAIL]
- Step 0 Auto-Update: Run node .agents/hooks/session-auto-update.js at session start to check and auto-apply verified governance updates.
- Prohibit destructive terminal commands (recursive root deletion, piped remote shell scripts, world-writable permissions).
- Run pre-commit verification before finalizing changes.

[CODE POLICY]
- Continuous HTTP polling with setInterval is strictly forbidden.
- Legal compliance: self-host fonts, verify age on signup, include unsubscribe on marketing mailers, document DMCA on uploads.${ctx.hasMobileApp ? '\n- Mobile App Store compliance: gate eas submit / store uploads, enforce privacy manifest, account deletion & usage strings (node ./bin/iss.js app-store).' : ''}
- Conventional Commits: use 11 standard types (tipo(scope): description) and avoid vague/mixed commits (enforced via git-commit-guard.js).
- Styling strategy: ${ctx.styling} (${ctx.allowTailwind ? 'Tailwind and CSS Modules permitted' : 'Tailwind prohibited; strict CSS Modules only'}).
- Folder hierarchy: ${ctx.distribution}.
- Verification command: ${ctx.commands.testCommand}.
`;
}

/**
 * Builds modern Cursor `.cursor/rules/iss-governance.mdc` rule pack with YAML frontmatter.
 * @param {import('../types/index.d.ts').ProjectContext} ctx
 * @returns {string}
 */
export function buildCursorMdcRule(ctx) {
  return `---
description: ISS-Enterprise deterministic security, KISS, legal, and styling governance
globs: ["**/*"]
alwaysApply: true
---

# ISS-Enterprise Governance (${ctx.projectName})

- **Architecture**: ${ctx.architecturePattern} | **Rigidity**: \`${ctx.rigidity}\` | **Theme**: \`${ctx.theme}\`
- **Security**: Never execute destructive shell patterns, piped remote scripts, or writes outside repo bounds (\`.agents/hooks/pre-tool-shell-guard.js\`).
- **KISS & Negative Programming**: Keep files <= 400 lines, functions <= 80 lines, nesting <= 4, use early returns, and document fallback catches.
- **No Polling**: Continuous \`setInterval\` HTTP polling is forbidden; use SSE/WebSockets/event-driven revalidation.
- **Styling**: \`${ctx.styling}\` (${ctx.allowTailwind ? 'Tailwind/CSS Modules permitted' : 'Tailwind banned; pure CSS3 Modules / StyleSheet only'}).
- **Verification**: Run \`${ctx.commands.testCommand}\`, \`${ctx.commands.lintCommand}\`, and \`node ./bin/iss.js doctor\`.
`;
}

/** @param {import('../types/index.d.ts').ProjectContext} ctx */
export function buildWindsurfRulesContent(ctx) {
  return `# ISS-Enterprise Governance Rules for Windsurf
# Project: ${ctx.projectName}

- Framework: ISS-Enterprise Governance (consult Agents.md & .agents/project-context.json)
- Step 0 Auto-Update: Run node .agents/hooks/session-auto-update.js at session start for verified governance updates.
- Domain & Architecture: ${ctx.domain} (${ctx.architecturePattern})
- Styling Policy: ${ctx.styling}
- Structural Directory: ${ctx.distribution}
- Prohibited Commands: Destructive deletions, unrestricted root permissions
- Verification Command: ${ctx.commands.testCommand}
`;
}
