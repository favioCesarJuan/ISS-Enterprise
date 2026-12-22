---
name: css-crossbrowser-caniuse
description: >-
  Audits modern CSS features against official Can I Use (Fyrd/caniuse) and
  WebStatus Baseline browser support data, enforcing progressive enhancement
  with native CSS cascade fallbacks or @supports / @supports selector() whenever
  global usage is below 95% or any core browser (Chrome, Edge, Safari, iOS
  Safari, Firefox) lacks full support. Trigger for web CSS, SCSS, CSS Modules,
  and component <style> blocks (Astro, Next.js, Vite, Vue, Svelte). Do NOT
  trigger for React Native / Expo StyleSheet, backend, SQL, or infra tasks.
---

# CSS Cross-Browser Compatibility & Progressive Enhancement (Can I Use + Baseline)

## Role & Ecosystem Synergy
- **Scope**: Web CSS surfaces only (`*.css`, `*.module.css`, `*.scss`, `<style>` blocks in `.astro`/`.vue`/`.svelte`, Tailwind custom CSS layers). **Never** apply to React Native / Expo `StyleSheet.create(...)`.
- **Synergy with Project Governance**:
  - Run alongside `modern-web-guidance` (which selects modern web APIs) and `design-system-and-ui` (which governs CSS Modules vs `ALLOW_TAILWIND=true`, design tokens, and visual hygiene).
  - Do **not** manually duplicate vendor prefixes already handled by the project's `Autoprefixer`, `PostCSS`, or `LightningCSS` (`@tailwindcss/vite` / Tailwind v4).
  - If the project defines `browserslist` in `package.json` or `.browserslistrc`, respect those targets alongside the default policy.

---

## Default Support Policy

A modern CSS feature may be used **directly (without fallback)** only when **both** conditions hold:
1. **Global user coverage** is **`>= 95%`** full support (`usage_perc_y` in Can I Use, or Baseline **Widely Available**).
2. **All 5 core browsers** have full support (`y`, not partial `a` or unsupported `n`) in their current release:
   - `Chrome` (`chrome`)
   - `Edge` (`edge`)
   - `Safari` (`safari`)
   - `iOS Safari` (`ios_saf`)
   - `Firefox` (`firefox`)

If **either** condition fails (or support is partial `a` with known caveats), you **MUST** apply **Progressive Enhancement** (base fallback first, modern enhancement second).

---

## Mandatory Workflow

### Step 1 — Check Real Support Data (Never Guess from Memory)
Run the bundled zero-dependency checker script before writing or refactoring modern CSS:

```bash
# Check one or more CSS features / properties
node ~/.gemini/config/skills/css-crossbrowser-caniuse/scripts/check-css-support.mjs subgrid container-queries oklch :has

# Audit an existing stylesheet for unsupported modern CSS & @supports not antipatterns
node ~/.gemini/config/skills/css-crossbrowser-caniuse/scripts/check-css-support.mjs --file src/styles/layout.module.css

# Custom threshold or JSON output
node ~/.gemini/config/skills/css-crossbrowser-caniuse/scripts/check-css-support.mjs anchor-positioning --threshold 95 --json
```

- **Data sources**: Official Can I Use JSON (`Fyrd/caniuse/main/data.json`, cached locally for 7 days in `~/.cache/css-crossbrowser-caniuse/`) + Official WebStatus Baseline API (`api.webstatus.dev`) for bleeding-edge CSS features (`@starting-style`, `field-sizing`, `light-dark()`, `interpolate-size`), with a built-in offline fallback when running in a network-restricted sandbox.
- If the script runs offline (`source: "offline-fallback"`), note that in your verification summary and re-verify online before shipping if exact latest percentages matter.

### Step 2 — Choose the Right Fallback Mechanism
Never default blindly to `@supports (...)` for everything — pick the exact strategy from the decision matrix below (see full examples in [progressive-enhancement-patterns.md](./references/progressive-enhancement-patterns.md)):

| Verdict from Script | When to Use | Pattern |
| :--- | :--- | :--- |
| `SAFE_DIRECT` | Global `>= 95%` AND all 5 core browsers `y` | Use modern CSS directly. No `@supports` wrapper needed. |
| `FALLBACK_CASCADE` | Single independent property/value (`oklch()`, `color-mix()`, `dvh`/`svh`, `text-wrap: balance`, `light-dark()`) | Write the universal fallback declaration first, then the modern declaration immediately after. Older browsers ignore the unknown value cleanly with zero `@supports` boilerplate. |
| `FALLBACK_AT_SUPPORTS` | Coupled multi-property layout/visual upgrades (`subgrid`, `container-type`, `backdrop-filter`, `animation-timeline`, `anchor-name`) | Write a complete working fallback block first, then wrap the modern multi-property override in `@supports (<prop>: <val>) { ... }`. |
| `FALLBACK_AT_SUPPORTS_SELECTOR` | Modern selectors (`:has()`, `:focus-visible`, CSS Nesting) | Write base styles first, then wrap the enhanced rules in `@supports selector(<sel>) { ... }`. |
| `FALLBACK_AT_RULE_SAFE` | At-rules (`@layer`, `@starting-style`, `@scope`, `@property`, `@view-transition`) | Follow safe degradation rules in [progressive-enhancement-patterns.md](./references/progressive-enhancement-patterns.md). **Never** wrap `@layer` inside `@supports` (breaks cascade order) and **never** rely on `@supports at-rule(...)`. |

### Step 3 — Mandatory Cross-Browser Guardrails
1. **Never use `@supports not (...)` for fallbacks**: Older browsers that do not understand the new syntax inside `@supports` (such as `selector()`) skip the `@supports not` block and end up with zero styling. Always write **fallback first, `@supports (...)` override second**.
2. **Check partial support (`a`) and prefixes (`x`)**: When Can I Use reports `a` (partial) or `x` (prefixed, e.g., `-webkit-backdrop-filter`), verify whether the project's PostCSS/LightningCSS adds the prefix; if not, include both `-webkit-` and standard properties inside the `@supports` probe (`@supports ((-webkit-backdrop-filter: blur(8px)) or (backdrop-filter: blur(8px)))`).
3. **Preserve readability and KISS**: Do not wrap already widely supported features (Flexbox, Grid, `gap`, CSS Custom Properties `--var`, `clamp()`, `aspect-ratio`) in redundant `@supports` blocks.

### Step 4 — Automatic Post-Edit Hook, Incremental Cache & Mandatory User Report
- Projects with web CSS surfaces run `.agents/hooks/post-edit-css-support.js` (`postInvocation`), which maintains an incremental state memory in `.agents/.cache/css-support-state.json` (stat `mtimeMs` + `size` fast-path + SHA-256 content hash) so unchanged files are never re-read or re-parsed.
- **First run**: If `.agents/.cache/css-support-state.json` does not exist yet, the hook automatically executes a full baseline audit of all web CSS files in the project, stores the memory snapshot, and outputs the initial findings report.
- **After fixing styles**: Re-run the hook (or `check-css-support.mjs --file <modified.css>`) to verify `0` `@supports not` antipatterns and confirm resolved findings.
- **Mandatory User Summary**: Whenever you finish reviewing or modifying styles to add cross-browser fallbacks, explicitly inform the user:
  1. **Which CSS files and properties were modified** (or cleared as safe).
  2. **Why each change was required** (exact Can I Use global % coverage, which core browser lacked full support or had partial support, and why cascade vs `@supports` vs `@supports selector()` was chosen).
