# Plan de Implementación: Consolidación Arquitectónica ISS-Enterprise + STNG (v2.5.0)

> **Fecha:** 2026-12-04  
> **Objetivo:** Cerrar el circuito completo `entrevista (advisor) -> generador (generator) -> runtime determinista (STNG hooks) -> auditoría (iss doctor)` bajo un manifiesto declarativo JSON (`governance.manifest.json`), manteniendo **0 dependencias de runtime** y compatibilidad total con ESM + JSDoc + `tsc --noEmit`.

---

## Invariantes de Ejecución (Reglas para Hydrogen)

1. **Cero dependencias de runtime:** `package.json#dependencies` permanece vacío. Solo stdlib `node:*`.
2. **Frontera `.agents/hooks/` autocontenida:** ningún archivo dentro de `.agents/hooks/` puede importar desde `../../src/`. Toda utilidad compartida entre hooks y `src/` vive en `.agents/hooks/` (ej. `.agents/hooks/policy-loader.js`) y se copia en `src/generator.js` (`canonicalHooks`), `src/updater.js` y `.agents/hooks/session-auto-update.js`.
3. **Compatibilidad hacia atrás:** todos los tests existentes en `test/suite.js` (40/40) y `npm run typecheck` deben pasar tras cada Work Package.
4. **Dogfooding KISS:** cada archivo nuevo o editado debe pasar `node .agents/hooks/post-edit-policy-check.js <archivo>` con `0 ERROR` (`<= 400` líneas no vacías, `<= 4` niveles de anidamiento, `<= 5` parámetros, `<= 80` líneas por función, sin `catch {}` vacíos).
5. **Preservar cambios previos:** no revertir ni alterar `.agents/skills/workflow-and-coordination/SKILL.md` sin autorización.

---

## Work Packages

### WP-0 — Primitivas multiplataforma y corrección de bugs inmediatos
- **Crear `.agents/hooks/policy-loader.js`**:
  - `isDirectExecution(importMetaUrl)` usando `fileURLToPath(importMetaUrl)`.
  - `findBinaryOnPath(binaryName)` sin `spawnSync('which', ...)` (compatible Linux/macOS/Windows).
  - `checkNodeCveBaseline(versionStr)` centralizado (retorna `NOT_VERIFIED` para versiones futuras no catalogadas).
  - `parseDotEnvFile(envPath)` y `loadEffectivePolicy(rootDir, overrides)`.
- **Reemplazar `new URL(import.meta.url).pathname`** por `fileURLToPath(import.meta.url)` en `src/` y `.agents/hooks/`.
- **Reemplazar `spawnSync('which', ...)`** por `findBinaryOnPath(...)` en `src/auditor.js`, `src/updater.js`, `.agents/hooks/session-auto-update.js`, `.agents/hooks/skill-security-scanner.js`.
- **Corregir bugs puntuales:**
  - `src/cli.js`: `iss skills create <name> [dir]` (antes leía `args[1]` para ambos).
  - `src/cli.js`: pasar `techStack: profile.techStack` a `configureIndispensableTriad(...)`.
  - `src/auditor.js`: `auditProductionConfigHygiene` no emite `logPass` si hubo fallos.
  - `src/generator.js`: `buildPreCommitHookContent` seguro para archivos con espacios (`--staged`) y fallback de versión dinámico desde `package.json`.

### WP-1 — Governance as Code: Manifiesto Declarativo y Contrato ISS–STNG
- **Actualizar `types/index.d.ts`** con `GovernanceManifest`, `StngRuntimeContract`, `ManagedFileEntry`, `SkillProvenanceEntry`, `EffectivePolicy`, `ContractCompatibilityResult`.
- **Crear `src/manifest.js`**:
  - `MANIFEST_SCHEMA_VERSION = '1.0'`, `STNG_CONTRACT_VERSION = '1.0.0'`, `STNG_PROTOCOL_VERSION = '2.0.0'`.
  - `buildGovernanceManifest`, `readGovernanceManifest`, `validateGovernanceManifest`, `checkStngContractCompatibility`, `migrateLegacyStateToManifest`.
- **Conectar hooks STNG a `loadEffectivePolicy`** en `pre-tool-shell-guard.js`, `post-edit-policy-check.js`, `git-commit-guard.js`, `pre-commit-style-guard.js`.
- **Actualizar `src/generator.js`, `src/updater.js`, `.agents/hooks/session-auto-update.js`** para emitir, validar y actualizar `.agents/governance.manifest.json` preservando decisiones de usuario.

### WP-2 — Detector con Jerarquía de Confianza y Escaneo Multi-Workspace
- **Actualizar `src/detector.js`** (`< 380` líneas):
  - `discoverWorkspaceUnits(rootDir)` para `apps/*`, `packages/*`, `services/*`, `libs/*`.
  - Clasificación: `detected` (0.70), `active` (0.95), `inferred` (0.60), `confirmed` (1.0), `deprecated` (0.0).
  - Derivar `techStack` legacy desde `techInventory` excluyendo `deprecated`.
- **Actualizar `src/advisor.js` y `src/cli.js`** para confirmar tecnologías detectadas/inferidas y mostrar `workspaces` + estados en `iss inspect`.

### WP-3 — Registro de Modelos Desacoplado y Disponibilidad Honesta
- **Crear `config/model-registry.json`** (catálogo 2026 + aliases legacy) e incluir `"config"` en `package.json#files`.
- **Actualizar `src/fleet-manager.js`**:
  - `loadModelRegistry()` (bundled + cache `.agents/.model-registry-cache.json` + override `.agents/model-registry.local.json`).
  - `detectAvailableFleet()` honesto: `configuredProviders`, `recommendedProviders`, `fallbackUsed`, `providerStates` (`CONFIGURED | DETECTED_LOCAL | UNCONFIGURED`, `UNVERIFIED | VALIDATED | FAILED`).
  - `verifyLocalOllamaAvailability()` opt-in (`--verify-models`).
- **Actualizar `src/cli.js`**: añadir subcomando `iss fleet [status|verify]` y distinguir proveedores configurados vs defaults en `iss inspect`.

### WP-4 — Generador Transaccional con Protección y Rollback Automático
- **Crear `src/transaction.js`**:
  - `planTransaction`, `executeTransaction`, `mergeManagedGitHook`, `mergePreservedMarkdown`.
  - Backup temporal `.agents/.tx-backup.<ts>`, validación post-escritura y rollback atómico ante fallos.
  - Protección de archivos editados manualmente (`SKIP_CONFLICT` salvo `--force`) y bloques cercados en Git hooks.
- **Refactorizar `src/generator.js`** para usar `executeTransaction` y exportar `generateGovernanceArchitectureWithReport` manteniendo `generateGovernanceArchitecture` retornando `string[]`.

### WP-5 — `iss doctor` de Nueva Generación (Presencia/Validez/Efectividad + Scorecard)
- **Crear `src/auditor-checks.js`** (para mantener ambos módulos `< 380` líneas KISS) y refactorizar `src/auditor.js`:
  - 8 áreas: `manifest_contract`, `runtime_integrity`, `hook_execution`, `skill_security`, `mcp_configuration`, `security_hygiene`, `sdd_compliance`, `model_availability`.
  - Madurez de hooks: `ABSENT | PRESENT | VALID | EFFECTIVE` (incluyendo `node --check`, permisos `+x` POSIX y ejecución `--test`).
  - Estados explícitos: `PASS | WARNING | FAIL | NOT_VERIFIED` y Scorecard `0–100`.
  - Ejecutar realmente `verifySkillIntegrity` sobre `.agents/skills/*` y `loadEffectivePolicy` para estilos.
- **Actualizar `src/cli.js`**: soportar `iss doctor [--json] [--fast] [--strict-unverified] [--run-spec-tests] [--no-exit]`.

### WP-6 — Unificación y Endurecimiento del Escáner de Skills
- **Mejorar `.agents/hooks/skill-security-scanner.js`**:
  - Reglas Unicode invisible/bidi (`[\u200B-\u200F\u202A-\u202E\u2066-\u2069]`), base64 + ejecución, `BypassSandbox: true`/`sudo`/`chmod +s`.
  - `scanSkillContent`, `analyzeSkillCapabilities`, `verifySkillProvenance`.
- **Refactorizar `src/skill-engine.js`**: delegar `validateSkillSafety` en `scanSkillContent`.
- **Registrar `skillsRegistry`** en `governance.manifest.json`.

### WP-7 — SDD Spec-to-Test Traceability y Cold Review Read-Only
- **Actualizar `src/spec-checker.js`**:
  - Parsear `test_files`, `verification_commands` y requisitos `- [ ] REQ-...`.
  - Validar existencia de `test_files`, enlace ligero y ejecución opcional (`--run-tests` con allowlist de binarios).
  - Añadir `buildColdReviewPacket(rootDir, slug)` (`ZERO_CONTEXT_READ_ONLY`).
- **Actualizar `src/cli.js`**: `iss spec check --run-tests` y `iss spec review-packet <slug>`.

### WP-8 — Claridad de Producto (4 Subsistemas), Copy Estándar, Scaffolding Opt-In y Dogfooding
- **Reorganizar `handleHelp` en `src/cli.js`** en 4 subsistemas (`Project Intelligence`, `Agent Orchestration`, `Governance Engine`, `Compliance & Observability`) y limpiar vocabulario naval del modo `standard`.
- **Actualizar `src/scaffolder.js` y `src/cli.js`**: adaptadores opt-in `--official-cli` con fallback offline + scorecard automático al crear proyecto.
- **Dogfooding**: actualizar `.mcp/mcp-servers.config.json` y `config/models.config.json`.

### WP-9 — Matriz de Pruebas de Verificación y CI Multiplataforma
- **Añadir suites en `test/`** invocadas desde `test/suite.js`:
  - `test/e2e-closed-loop.test.js` (Astro SSG + NestJS API + Python RAG en repos Git reales temporales).
  - `test/transaction-rollback.test.js`.
  - `test/security-adversarial.test.js`.
  - `test/doctor-maturity.test.js`.
  - `test/detector-monorepo-confidence.test.js`.
  - `test/upgrade-migration.test.js`.
- **Actualizar `.github/workflows/ci.yml`** manteniendo `Run Suite on Node 20.x` y añadiendo `cross-platform` (`macos-latest`, `windows-latest`).
