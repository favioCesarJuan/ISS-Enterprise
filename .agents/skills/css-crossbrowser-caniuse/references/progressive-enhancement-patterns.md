# Progressive Enhancement & `@supports` Patterns Reference

Always follow **Fallback First -> Modern Upgrade Second**. Never place fallback styles inside `@supports not (...)`.

---

## 1. Cascade Fallback (Single Independent Property/Value)
Use when a single declaration can be safely ignored by older browsers without breaking sibling properties.

### Modern Color Spaces (`oklch()`, `color-mix()`, `light-dark()`)
```css
.badge {
  /* Universal fallback */
  background-color: #1e3a8a;
  color: #f9fafb;
  /* Progressive upgrade (ignored cleanly if unsupported) */
  background-color: oklch(0.37 0.14 264);
  border-color: color-mix(in oklch, currentColor 20%, transparent);
}
```

### Dynamic Viewport Units (`dvh` / `svh`)
```css
.hero {
  min-height: 100vh;
  min-height: 100svh;
}
```

### Balanced Headlines (`text-wrap: balance` / `pretty`)
```css
.heading {
  /* Naturally degrades to standard line wrapping */
  text-wrap: balance;
}
```

---

## 2. `@supports (property: value)` (Coupled Multi-Property Upgrades)
Use when applying only part of the modern styles without the rest would break layout or contrast.

### CSS Subgrid (`grid-template-rows: subgrid`)
```css
.card {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

@supports (grid-template-rows: subgrid) {
  .card {
    display: grid;
    grid-row: span 3;
    grid-template-rows: subgrid;
  }
}
```

### Container Queries (`@container`)
Test `container-type: inline-size` (do not use `@supports at-rule(@container)`):
```css
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: 1.25rem;
}

@supports (container-type: inline-size) {
  .card-wrapper {
    container-type: inline-size;
  }

  @container (min-width: 36rem) {
    .card-grid {
      grid-template-columns: 1fr 2fr;
    }
  }
}
```

### Backdrop Filter (`backdrop-filter`)
Notice translucent backgrounds must stay readable when blur is unavailable:
```css
.glass-header {
  /* Higher opacity fallback so text remains WCAG AA/AAA readable */
  background-color: rgba(15, 17, 23, 0.94);
}

@supports ((-webkit-backdrop-filter: blur(12px)) or (backdrop-filter: blur(12px))) {
  .glass-header {
    background-color: rgba(15, 17, 23, 0.72);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
  }
}
```

### CSS Anchor Positioning (`anchor-name` / `position-anchor`)
```css
.tooltip {
  position: absolute;
  top: calc(100% + 0.5rem);
  left: 0;
}

@supports (anchor-name: --a) and (position-area: top) {
  .trigger {
    anchor-name: --tooltip-trigger;
  }
  .tooltip {
    position: fixed;
    position-anchor: --tooltip-trigger;
    position-area: top center;
    top: auto;
    left: auto;
  }
}
```

### Scroll-Driven Animations (`animation-timeline`)
```css
.progress-bar {
  /* Hidden or static fallback when unsupported */
  opacity: 0;
}

@supports (animation-timeline: scroll()) {
  @media (prefers-reduced-motion: no-preference) {
    .progress-bar {
      opacity: 1;
      transform-origin: left center;
      animation: grow-x linear both;
      animation-timeline: scroll(root);
    }
  }
}
```

---

## 3. `@supports selector(...)` (Modern Selectors)

### Parent Selector (`:has()`)
```css
.form-field {
  border: 1px solid #cbd5e1;
}

@supports selector(:has(*)) {
  .form-field:has(:user-invalid) {
    border-color: #dc2626;
  }
}
```

---

## 4. At-Rules & Special Cases (`FALLBACK_AT_RULE_SAFE`)

- **`@layer`**: Never wrap `@layer` inside `@supports`. Declare layer order at top-level (`@layer reset, tokens, base, components, utilities;`).
- **`@starting-style`**: Safe as progressive enhancement for entry transitions (browsers without it simply render the end state immediately without animation). Always keep the visible final state outside `@starting-style`.
- **`@property`**: Always define a fallback value on the element or `:root` (`--accent: #1e3a8a;`) so browsers without `@property` still resolve the custom property cleanly.
- **`@view-transition`**: Progressive enhancement by design; pages still navigate normally when unsupported.
- **`@scope`**: If Safari/Firefox target versions lack `@scope`, prefer CSS Modules (`*.module.css`) for guaranteed encapsulation rather than depending on `@scope` alone.

---

## 5. Anti-Patterns to Avoid
- **Bad**: `@supports not (display: grid) { ... }` — breaks if an older engine fails to parse the `@supports` condition.
- **Bad**: Wrapping universally supported features (`display: flex`, `display: grid`, `var(--x)`, `clamp()`) in `@supports`.
- **Bad**: Applying browser CSS rules or `@supports` inside React Native / Expo `StyleSheet.create(...)`.
