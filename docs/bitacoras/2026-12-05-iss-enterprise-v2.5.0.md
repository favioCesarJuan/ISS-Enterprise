---
title: "ISS-Enterprise v2.5.0 — Consolidación de Circuito Cerrado y Governance as Code"
date: 2026-12-05
project: ISS-Enterprise
branch: feat/anti-ai-slop-style-guard
tags:
  - iss-enterprise
  - stng-framework
  - governance-as-code
  - bitacora
  - arquitectura
status: completed
---

# Bitácora Técnica — ISS-Enterprise v2.5.0 (2026-12-05)

> [!summary] Objetivo de la sesión
> Auditoría profunda contra revisión independiente del proyecto, diseño e implementación completa de los **10 Work Packages (WP-0 a WP-9)** para cerrar el bucle `entrevista -> manifiesto -> hooks STNG -> auditoría (iss doctor)`, más generación del Manual Técnico Completo en Markdown y PDF.

---

## 1. Hallazgos críticos resueltos (que no eran visibles en análisis estático)

1. **Circuito roto entre generador y hooks STNG:** `generator.js` escribía `ALLOW_TAILWIND` y `SHIELD_RIGIDITY` en `.agents/.env`, pero los hooks solo leían `process.env`. Resuelto con `.agents/hooks/policy-loader.js` (`loadEffectivePolicy`) leyendo `.agents/governance.manifest.json`.
2. **Import roto en proyectos headless/greenfield:** `session-auto-update.js` importaba estáticamente `pre-commit-style-guard.js`, que no se copiaba en proyectos sin UI. Resuelto moviendo `hasUiSurface()` a `policy-loader.js`.
3. **Empaquetado npm:** `"config"` faltaba en `package.json#files`. Corregido para incluir `config/model-registry.json`.
4. **Bugs en CLI y Auditor:** `iss skills create` leía mal `args[1]`, `chrome-devtools` MCP no se activaba por falta de `techStack`, y `auditProductionConfigHygiene` emitía falso `PASS` aun con secretos expuestos. Todos corregidos.

---

## 2. Cambios implementados (WP-0 a WP-9)

- **Governance as Code ([[src/manifest.js]]):** Manifiesto único `.agents/governance.manifest.json` (`schemaVersion: "1.0"`) y contrato versionado `iss-stng-governance@1.0.0` con checksums SHA-256 de hooks y migración desde versiones legacy (`v2.1`–`v2.4`).
- **Detector Multi-Workspace + Confianza ([[src/detector.js]]):** Escaneo de `apps/*`, `packages/*`, `services/*`, `libs/*` con jerarquía `confirmed` / `active` / `detected` / `inferred` / `deprecated`.
- **Registro de Modelos Desacoplado ([[config/model-registry.json]], [[src/fleet-manager.js]]):** Disponibilidad honesta (`CONFIGURED`, `DETECTED_LOCAL`, `UNCONFIGURED / UNVERIFIED`) y nuevo subcomando `iss fleet [status|verify]`.
- **Despliegue Transaccional con Rollback ([[src/transaction.js]], [[src/generator.js]]):** Protección `SKIP_CONFLICT` para archivos modificados por el usuario, bloques cercados `# >>> ISS-ENTERPRISE MANAGED START` en Git hooks (convivencia con Husky) y rollback automático si falla la validación post-escritura.
- **Next-Gen `iss doctor` ([[src/auditor.js]], [[src/auditor-checks.js]]):** Scorecard `0–100`, 8 áreas, 4 estados explícitos (`PASS`, `WARNING`, `FAIL`, `NOT_VERIFIED`), madurez de hooks (`ABSENT -> PRESENT -> VALID -> EFFECTIVE`) y escaneo real de `.agents/skills/*`.
- **Escáner Unificado de Skills ([[.agents/hooks/skill-security-scanner.js]]):** Detección de Unicode invisible/bidi, `base64` + shell, `BypassSandbox: true`, `analyzeSkillCapabilities()` y `verifySkillProvenance()`.
- **SDD Traceability + Cold Review ([[src/spec-checker.js]]):** Soporte para `test_files`, `verification_commands`, requisitos `REQ-xxx`, `iss spec check --run-tests` e `iss spec review-packet <slug>`.
- **4 Subsistemas + Scaffolding Opt-In ([[src/cli.js]], [[src/scaffolder.js]]):** Ayuda agrupada en *Project Intelligence*, *Agent Orchestration*, *Governance Engine* y *Compliance & Observability*, más `--official-cli` opt-in.
- **Suite de Pruebas y CI Multiplataforma ([[test/suite.js]], [[.github/workflows/ci.yml]]):** 6 nuevas suites (`e2e-closed-loop`, `transaction-rollback`, `security-adversarial`, `doctor-maturity`, `detector-monorepo-confidence`, `upgrade-migration`) y matriz `macos-latest` / `windows-latest`.

---

## 3. Documentación generada

- Plan técnico: `docs/plans/2026-12-04-iss-enterprise-hardening-plan.md`
- Manual completo (Markdown): `docs/MANUAL_COMPLETO.md`
- Manual completo (PDF): `docs/MANUAL_COMPLETO.pdf`

---

## 4. Verificación

- `npm test`: **46/46 Tests Passed**
- `npm run typecheck`: **0 errores** (`tsc --noEmit` strict + checkJs)
- `iss doctor --fast --json`: **OK**

---

## 5. Nota sobre Auto-Actualización en Proyectos Existentes

> [!important] Comportamiento de `session-auto-update.js`
> 1. Se dispara al inicio de sesión cuando el host ejecuta `.agents/hooks.json` (`sessionStart`) o cuando el agente ejecuta Step 0 (`node .agents/hooks/session-auto-update.js`).
> 2. Compara semver (`compareSemver(upstreamVersion, lockInfo.version) > 0`) con cooldown de 6h (`DEFAULT_COOLDOWN_MS`), pasando por las 4 compuertas de seguridad antes de aplicar.
> 3. **Fuente de actualización (`resolveUpdateSource`):** si existe un repo hermano local (`../ISS-Enterprise`), actualiza desde ahí; si no, clona la rama por defecto (`main`) de GitHub. Por ello, los proyectos remotos recibirán `v2.5.0` automáticamente en cuanto `feat/anti-ai-slop-style-guard` se fusione a `main`.
