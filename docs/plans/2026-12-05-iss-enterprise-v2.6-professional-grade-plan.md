# ISS-Enterprise v2.6.0 Professional Grade Plan

**Date:** 2026-12-05  
**Target Version:** `2.6.0`  
**Owner:** Antigravity / Hydrogen Execution Team  
**Objective:** Close all 7 professional-grade gaps identified in the independent STNG-framework comparative audit while keeping zero runtime dependencies, zero breaking test changes, `tsc --noEmit` cleanliness, and `{"healthy":true,"issues":[]}` self-governance parity.

---

## Work Packages

### WP-0: Versioning & Plan Persistence
- Persist this execution plan in `docs/plans/2026-12-05-iss-enterprise-v2.6-professional-grade-plan.md`.
- Bump `package.json` `"version"` from `"2.5.0"` to `"2.6.0"`.

### WP-1: Real Multi-Agent Interoperability
- Extend `.agents/hooks/policy-loader.js` with:
  - `normalizeHookPayload(rawPayload)`: normalizes both Antigravity (`{ tool, args }`) and Claude Code (`{ hook_event_name, tool_name, tool_input }`) payloads into `{ kind, toolName, command, targetPath, isClaudeCode, raw }`.
  - `formatHookOutput(verdict)`: outputs Claude Code-compatible JSON (`hookSpecificOutput` with `permissionDecision: 'deny'` / `decision: 'block'`, `reason`) alongside `continue: false` and exit code `2` on hard block (`0` on allow), supporting both Claude Code and Antigravity hooks cleanly.
- Update `.agents/hooks/pre-tool-shell-guard.js`, `.agents/hooks/edit-circuit-breaker.js` (also adding stdin CLI mode), `.agents/hooks/git-commit-guard.js`, and `.agents/hooks/app-store-compliance-guard.js` to consume `normalizeHookPayload` and `formatHookOutput`.
- Update `src/generator.js` + `src/generator-templates.js` to emit:
  - `.claude/settings.json` (merging `hooks.PreToolUse` safely without overwriting user keys).
  - `.cursor/rules/iss-governance.mdc` (modern Cursor rule format with frontmatter) while preserving `.cursorrules` for backward compatibility.

### WP-2: Supply-Chain Hardening for Auto-Update
- Make remote updates safe-by-default (`AUTO_UPDATE_REMOTE_APPLY=false` -> `notify` mode when `sourceInfo.isLocal === false`, unless `options.force` or explicit env opt-in). Local sibling repository updates and local test fixtures remain seamlessly automatic.
- Strengthen quarantine security gates in `.agents/hooks/session-auto-update.js` and `src/updater.js` by adding AST/syntax verification (`node --check` on `.js` hook files) and backdoor pattern scanning (`child_process` piped execution, obfuscated `Buffer.from(..., 'base64')` eval, `curl | bash`, `process.env` exfiltration).

### WP-3: Configurable Rule Packs & Zero False Positives
- Support `governance.rulePacks` and `governance.disabledRules` in `governance.manifest.json`, `.agents/.env` (`DISABLED_RULES`), `types/index.d.ts`, `src/manifest.js`, and `.agents/hooks/policy-loader.js` (`isRuleActive(ruleId, policy, requiredPack)`).
- Fix `NO_TAILWIND_IMPORT` false positives in `.agents/hooks/post-edit-policy-check.js` by skipping `test/**` and `*.test.*` files and anchoring checks outside comments/string literals (`ctx.stripped`).
- Exempt CLI/UI formatter modules cleanly via `CLI_CONSOLE_EXEMPT_REGEX`.
- Wire `isRuleActive(..., 'legal')` in `.agents/hooks/post-edit-legal-check.js` and `isRuleActive(..., 'ui-slop')` in `.agents/hooks/pre-commit-style-guard.js`.

### WP-4: Executable Cold Review Runner (`iss spec review <slug>`)
- Create `src/cold-reviewer.js` (`buildColdReviewPacket`, `runColdReview`) implementing deterministic 3-gate evaluation (`Spec Completeness`, `Traceability & Scope Drift`, `Verification & Security Readiness`) plus optional native `fetch` cross-model execution (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OLLAMA_HOST`).
- Re-export `buildColdReviewPacket` from `src/spec-checker.js` for backward compatibility and wire `iss spec review <slug>` in `src/cli-handlers.js`.

### WP-5: Negative Programming Refactoring & Zero Self-Policy Warnings
- Apply Negative Programming (guard clauses, early returns, flat nesting `depth <= 4`, declarative rule tables, explicit intentional comments inside unavoidable fallback `catch` blocks).
- Eliminate ALL warnings/errors reported by `node .agents/hooks/post-edit-policy-check.js src/*.js .agents/hooks/*.js bin/iss.js`:
  - Compact `.agents/hooks/pre-commit-style-guard.js` via declarative `SLOP_RULES` table (`< 260` lines).
  - Flatten `.agents/hooks/monorepo-cascade-scope.js` (`depth <= 3`) and add explicit comments in fallback `catch` blocks across hooks and `src/spec-checker.js`.
  - Split `src/generator.js` (`src/generator-templates.js`), `src/advisor.js` (`src/advisor-heuristics.js`), and `src/cli.js` (`src/cli-handlers.js`), and shorten functions in `src/detector.js`, `src/manifest.js`, `src/updater.js`, and `.agents/hooks/session-auto-update.js` so every file is `<= 400` non-empty lines and every function is `<= 80` lines.

### WP-6: Professional Editorial Redesign of `MANUAL_COMPLETO.md` and `MANUAL_COMPLETO.pdf`
- Update `docs/MANUAL_COMPLETO.md` with complete v2.6.0 documentation (interoperability matrix, supply-chain hardening, Rule Packs, Cold Review CLI, Negative Programming self-governance).
- Design a print-ready HTML/CSS template using installed system typography (`Inter Display`, `Inter`, `Hack`), an executive cover page, semantic callout boxes, inline status badges, structured HTML architecture diagrams, clean page breaks, and convert to `docs/MANUAL_COMPLETO.pdf` via LibreOffice (`HOME=/tmp soffice --headless -env:UserInstallation=file:///tmp/lo_profile --convert-to pdf`).

### WP-7: Verification, New Tests & Re-Indexing
- Add `test/interoperability-and-packs.test.js` covering Claude Code payloads, `.claude/settings.json`, `.cursor/rules/iss-governance.mdc`, `disabledRules`, `NO_TAILWIND_IMPORT` test exemption, `runColdReview`, and self-policy check parity.
- Register in `test/suite.js` and run full `npm test`, `npm run typecheck`, `node .agents/hooks/post-edit-policy-check.js src/*.js .agents/hooks/*.js bin/iss.js`, and `node ./bin/iss.js doctor --fast`.
- Re-index repository in `codebase-memory-mcp`.
