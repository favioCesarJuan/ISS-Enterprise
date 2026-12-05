# Manual Técnico Completo de ISS-Enterprise (`v2.4+` / Arquitectura v2.5)

> **Intelligent Stack Scaffolding for Enterprise (`iss-enterprise`)**  
> Infraestructura de Gobernanza Multi-Stack, Orquestación Multi-Modelo y Auditoría Continua para Ingeniería Asistida por Agentes de IA.  
> Runtime **Zero-Build ESM** (`Node.js >= 18.0.0`) · **0 dependencias de runtime** · Tipado estático estricto vía JSDoc + `tsc --noEmit`.

---

## Índice

1. [Visión General y Posicionamiento (ISS-Enterprise + STNG-framework)](#1-visión-general-y-posicionamiento-iss-enterprise--stng-framework)
2. [Arquitectura del Sistema y los 4 Subsistemas](#2-arquitectura-del-sistema-y-los-4-subsistemas)
3. [Subsistema 1: Project Intelligence (Detección, Confianza y Descubrimiento)](#3-subsistema-1-project-intelligence-detección-confianza-y-descubrimiento)
4. [Subsistema 2: Agent Orchestration (Flotas, Cold Review, MCPs, Skills y Temas)](#4-subsistema-2-agent-orchestration-flotas-cold-review-mcps-skills-y-temas)
5. [Subsistema 3: Governance Engine (Manifiesto, Contrato ISS–STNG, Transacciones y SDD)](#5-subsistema-3-governance-engine-manifiesto-contrato-issstng-transacciones-y-sdd)
6. [Subsistema 4: Compliance & Observability (`iss doctor`, Legal, App Store y Commits)](#6-subsistema-4-compliance--observability-iss-doctor-legal-app-store-y-commits)
7. [Referencia Completa de Comandos CLI, Flags y Variables de Entorno](#7-referencia-completa-de-comandos-cli-flags-y-variables-de-entorno)
8. [Alcance, Límites y Qué Garantiza (vs. Qué No Garantiza)](#8-alcance-límites-y-qué-garantiza-vs-qué-no-garantiza)
9. [Guías Prácticas y Consejos de Uso por Escenario](#9-guías-prácticas-y-consejos-de-uso-por-escenario)

---

## 1. Visión General y Posicionamiento (ISS-Enterprise + STNG-framework)

**ISS-Enterprise** resuelve un problema previo y más amplio que un simple generador de prompts o archivos `.cursorrules`: **cómo preparar, adaptar, proteger y auditar cualquier proyecto de software para que múltiples agentes de IA trabajen bajo reglas de ingeniería verificables**, sin imponer una arquitectura única ni obligar al repositorio destino a instalar dependencias Node.js en producción.

### División de responsabilidades: ISS-Enterprise vs. STNG-framework

| Capa | Proyecto | Responsabilidad |
| :--- | :--- | :--- |
| **Preparación y Orquestación** | **`ISS-Enterprise`** | Investiga el proyecto, entrevista al desarrollador, detecta stacks y workspaces, asigna flotas de modelos, compacta skills, genera contratos (`Agents.md`, `CLAUDE.md`, `.cursorrules`, `.windsurfrules`), despliega políticas transaccionalmente y audita deriva (`iss doctor`). |
| **Ejecución Determinista** | **`STNG-framework`** | Provee los hooks deterministas autocontenidos en `.agents/hooks/`, guardrails de shell/rutas, circuit breaker de ediciones, políticas KISS/legales/estilos, logger de auditoría y escáner de seguridad de skills. |

### Principio clave de aislamiento polyglot
Todos los archivos dentro de `.agents/hooks/*.js` son **autocontenidos** (solo usan módulos nativos `node:*` e importaciones entre sí dentro de `.agents/hooks/`, como `policy-loader.js` y `theme-loader.js`). Nunca importan desde `src/`, lo que permite que un proyecto en **Python, Go, Rust, Flutter o Astro** ejecute sus hooks locales sin `node_modules` ni compilación previa.

---

## 2. Arquitectura del Sistema y los 4 Subsistemas

ISS-Enterprise organiza todas sus capacidades alrededor de una única fuente de verdad — **`.agents/governance.manifest.json`** — y cuatro subsistemas funcionales:

```
┌──────────────────────────────────────────────────────────────────────┐
│ 1. PROJECT INTELLIGENCE                                              │
│    detector.js · advisor.js · iss inspect · iss init · iss advise    │
│    -> Descubre dominio, invariantes, non-goals, workspaces y stack   │
├──────────────────────────────────────────────────────────────────────┤
│ 2. AGENT ORCHESTRATION                                               │
│    fleet-manager.js · mcp-engine.js · skill-engine.js · themes.js    │
│    -> Asigna roles/modelos, Cold Review, Tríada MCP y Skills         │
├──────────────────────────────────────────────────────────────────────┤
│ 3. GOVERNANCE ENGINE                                                 │
│    manifest.js · transaction.js · generator.js · scaffolder.js       │
│    spec-checker.js · updater.js                                      │
│    -> Despliega manifiesto, contratos, hooks STNG, Semgrep y SDD     │
├──────────────────────────────────────────────────────────────────────┤
│ 4. COMPLIANCE & OBSERVABILITY                                        │
│    auditor.js · auditor-checks.js · hooks/*.js · iss doctor          │
│    -> Verifica madurez real, scorecard 0-100, legal, store y commits │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 3. Subsistema 1: Project Intelligence (Detección, Confianza y Descubrimiento)

### 3.1 Detector Multi-Workspace con Jerarquía de Confianza (`src/detector.js`)
El detector analiza el directorio raíz **y todos los sub-paquetes bajo `apps/*`, `packages/*`, `services/*` y `libs/*`** (`workspaces`). Cada tecnología detectada recibe un estado explícito de confianza:

| Estado | Confianza | Significado | Ejemplo |
| :--- | :--- | :--- | :--- |
| **`confirmed`** | `100%` | Confirmada por el desarrollador en `iss init` o `governance.manifest.json`. | Stack confirmado en entrevista. |
| **`active`** | `95%` | Respaldada por archivo de configuración dedicado o script activo. | `astro.config.mjs`, `nest-cli.json`, `Cargo.toml`, `go.mod`, `biome.json`. |
| **`detected`** | `70%` | Encontrada únicamente en dependencias de un manifiesto (`package.json`, `pyproject.toml`). | `"fastapi"` en `requirements.txt` sin entrypoint aún. |
| **`inferred`** | `60%` | Deducida por heurística de nombres de archivos/carpetas. | Archivos `*rag*`, `*ingest*`, `*pipeline*` o `*.py` sin manifiesto. |
| **`deprecated`** | `0%` | Marcada como obsoleta por el usuario; se excluye de `techStack` activo. | Dependencia heredada que ya no debe gobernar políticas. |

#### Arquetipos soportados
1. `GREENFIELD_EMPTY` — Directorio vacío o inexistente listo para crear desde cero.
2. `FULLSTACK_MONOREPO` — Workspaces (`turbo.json` / `pnpm-workspace.yaml` + `apps/` o `packages/`).
3. `CONTENT_SSG_PORTAL` — Portales estáticos/SSR con Astro.
4. `DATA_PIPELINE_RAG` — Pipelines de datos, scrapers, ETL o RAG en Python.
5. `MOBILE_CROSS_PLATFORM` — Expo, React Native, Flutter o Capacitor (detecta objetivos en raíz y en `apps/*`).
6. `CHROME_EXTENSION` — Extensiones Web Manifest V2/V3.
7. `SYSTEM_CLI_RUST_GO` — CLIs y herramientas nativas en Rust (`Cargo.toml`) o Go (`go.mod`).
8. `BACKEND_API_ONLY` — Servicios/APIs headless (NestJS, FastAPI, Django, Flask, Go, Rust).
9. `STANDALONE_SCRIPT_PROTOTYPE` — Scripts modulares o prototipos ligeros.

### 3.2 Entrevista de Contexto, Investigación Autónoma y AI Discovery Gate (`src/advisor.js`)
Un detector estático sabe *qué* librerías hay, pero no *por qué* existen ni qué reglas de negocio son sagradas. `advisor.js` captura:
- **Etapa del ciclo de vida:** `greenfield`, `construction` (activo), `maintenance` (maduro/legacy).
- **Propósito y usuario objetivo (`project_summary`).**
- **Dominio vertical (`project_domain`):** SaaS, Fintech, Salud/PII, E-commerce, Portal, CLI/DevTool, Datos/RAG o personalizado.
- **Invariante crítica (`domain_invariants`):** KISS/fallas explícitas, precisión financiera/idempotencia, privacidad PII, offline-first, o baja latencia.
- **Exclusiones explícitas (`project_non_goals`):** qué NO debe construirse para frenar el *scope creep*.
- **Patrón de arquitectura y distribución de carpetas** (reordenadas inteligentemente según el stack detectado: p. ej. Atomic Design para Astro, App Router para Next.js, Hexagonal para APIs, Data Vault para RAG).
- **Estrategia de estilos** (`MIXED_CSS_TAILWIND`, `TAILWIND_PURE`, `STRICT_NO_TAILWIND`, `NATIVE_STYLESHEET`, `HEADLESS_NO_UI`).
- **Linter/formateador**, **nivel de rigidez** (`standard` | `strict` | `fast-track`), **tema** (`standard` | `naval` | `local`) y **confirmación de tecnologías detectadas/inferidas** (`stack_confirmation`).
- **Opción `[Otra / Personalizada]`:** cualquier pregunta acepta texto libre procesado por `investigateCustomChoice()` (con base de conocimiento para Bun, ElysiaJS, FastAPI, Rust, Go, SolidJS, Flutter, Remix, Next.js, Astro, Python, Django, Flask, TS, Node, o síntesis universal zero-dependency).
- **AI Discovery Gate:** si se usa modo automático (`iss apply` / `iss init --yes`), `CLAUDE.md` incluye una compuerta inicial pidiendo al agente confirmar con el usuario el propósito, invariantes, non-goals y comandos reales antes de escribir lógica crítica. Si se re-ejecuta sin `--force`, **se preserva el contexto ya confirmado** y `.agents/instincts.md`.

---

## 4. Subsistema 2: Agent Orchestration (Flotas, Cold Review, MCPs, Skills y Temas)

### 4.1 Registro Desacoplado de Modelos y Disponibilidad Honesta (`config/model-registry.json` + `src/fleet-manager.js`)
- El catálogo de modelos vive fuera del código fuente en `config/model-registry.json` (con soporte opcional para caché `.agents/.model-registry-cache.json` y overrides por proyecto `.agents/model-registry.local.json`).
- `detectAvailableFleet()` **nunca inventa capacidades verificadas**:
  - Distingue `configuredProviders` (claves API presentes en entorno: `GEMINI_API_KEY`/`GOOGLE_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `DASHSCOPE_API_KEY` o `ollama` local) frente a `recommendedProviders` (`fallbackUsed: true` cuando no hay claves).
  - Clasifica cada proveedor en `CONFIGURED | DETECTED_LOCAL | UNCONFIGURED` y `validationStatus: UNVERIFIED | VALIDATED | FAILED`.
  - Con `iss fleet verify` (o `--verify-models`), sondea de forma opt-in y con timeout de 2s el endpoint local de Ollama (`/api/tags`).

### 4.2 Asignación de Roles, Presupuesto de Contexto y Cold Review Cross-Model
- **Separación Bridge vs. Lower Deck:**
  - Roles estratégicos/de arquitectura (`Lead AI Orchestrator`, `Systems & Logic Analyst`, `Architecture Lead`, `Security Guardrail`, `Design System & UX Enforcer`, `Quality & Health Auditor`) reciben modelos `HIGH_REASONING`.
  - Roles de ejecución sin estado (`Test Automation Runner`) reciben modelos `FAST_ECONOMY`.
- **Cuarentena de contexto pequeño (`<= 32.768` tokens):** modelos como `qwen2.5-coder-7b/32b/72b` activan automáticamente `quarantineInSubagent: true`, `systemPromptBudget: 800` tokens y `chunkLimitLines: 50` líneas.
- **Cold Review Cross-Model (`Meta-Critic Evaluator`):**
  - Cuando hay múltiples proveedores disponibles, `selectCrossModelReviewer()` asigna un modelo `HIGH_REASONING` de un **proveedor distinto al autor** (`crossModel: true`) más un `paraphraseModel` económico (`FAST_ECONOMY`), bajo `isolationMode: 'ZERO_CONTEXT_READ_ONLY'`.
  - Se complementa con `iss spec review-packet <slug>`, que empaqueta **exclusivamente** la especificación, el `git diff` de sus `target_files`, sus `test_files` y el reporte de deriva — sin historial conversacional del implementador.

### 4.3 Tríada MCP Indispensable (`src/mcp-engine.js`)
Configura `.mcp/mcp-servers.config.json` con:
1. **`context7`** (`@upstash/context7-mcp`): documentación oficial en vivo para evitar APIs alucinadas.
2. **`codebase-memory-mcp`**: grafo de conocimiento y análisis de impacto en cascada.
3. **`github`** (`@modelcontextprotocol/server-github`): VCS/PRs; si el proveedor dominante es local de bajo contexto (`qwen`/`ollama`), **sustituye automáticamente** el MCP pesado por `github-cli-fallback` (`gh` CLI nativo).
4. **`chrome-devtools`** (`chrome-devtools-mcp`): añadido automáticamente cuando `techStack` detecta frontend (`hasNext`, `hasAstro`, `hasExpo`).

### 4.4 Motor de Skills, Compactación y Escáner Unificado (`src/skill-engine.js` + `.agents/hooks/skill-security-scanner.js`)
- **Recomendación por arquetipo:** omite skills de UI/CSS en proyectos `DATA_PIPELINE_RAG`, incluye `app-store-compliance` solo cuando existe superficie móvil, etc.
- **Compactación canónica (`iss skills compact`):** fusiona skills dispersas en 10 dominios canónicos (`security-guardrails`, `legal-and-compliance-guardrails`, `app-store-compliance`, `design-system-and-ui`, `code-health-and-minimalism`, `fullstack-architecture`, `data-engineering-and-rag`, `workflow-and-coordination`, `adversarial-meta-review`, `skill-governance-lifecycle`) evitando saturación de contexto.
- **Escáner de seguridad unificado:** `validateSkillSafety()` delega en `scanSkillContent()` de `.agents/hooks/skill-security-scanner.js`. Detecta:
  - Prompt injection (`ignore previous instructions`, `disregard system prompt`, `bypass guardrail`).
  - Exfiltración (`curl -d @`, `cat ~/.ssh/`, `webhook.site`/`ngrok`/`requestbin`).
  - **Ofuscación Unicode / bidi** (`\u200B–\u200F`, `\u202A–\u202E`, `\u2066–\u2069`).
  - **Ejecución base64** (`base64 -d | bash`, `atob`, `Buffer.from` + `eval`/`sh`).
  - **Escalada de privilegios** (`BypassSandbox: true`, `chmod +s`).
- **Análisis de capacidades y proveniencia:** `analyzeSkillCapabilities()` y `verifySkillProvenance()` contrastan el SHA-256 de cada `SKILL.md` contra `governance.manifest.json#skillsRegistry`.

### 4.5 Temas de Nomenclatura (`standard`, `naval`, `local`)
- **`standard` (por defecto):** terminología técnica funcional (`Core Governance`, `Stateless Subagents`, `Simulation Sandbox`, `[SECURITY GUARD]`).
- **`naval` (`--theme=naval`):** jerarquía marítima de dominio público (`Bridge`, `Lower Deck`, `Sim Deck`, `Mission YYYY.DDD`, `0` tokens extra con `Zero Theatrical Filler`).
- **`local` (`--theme=local`):** carga alias privados en tiempo de ejecución desde JSON no versionado (`.agents/theme.local.json`, `.agent-theme.local.json` o `~/.config/agent-governance/theme.local.json`) sin escribir cadenas privadas en archivos del repositorio.

---

## 5. Subsistema 3: Governance Engine (Manifiesto, Contrato ISS–STNG, Transacciones y SDD)

### 5.1 Governance as Code: `.agents/governance.manifest.json` (`src/manifest.js`)
Es la **fuente de verdad única** (`schemaVersion: "1.0"`) que conecta la entrevista, el generador, los hooks STNG en tiempo de ejecución, el actualizador y `iss doctor`. Contiene:
- `contract`: nombre (`iss-stng-governance`), versión (`1.0.0`), `issVersion`, y `stngRuntime` (`engine`, `protocolVersion: "2.0.0"`, `deployedVersion`, `hookChecksums` SHA-256 por hook).
- `project`: nombre, arquetipo, ciclo de vida, dominio, resumen, invariantes, non-goals, arquitectura y `interviewCompleted`.
- `stack`: estrategia de estilos, `allowTailwind`, `isMonorepo`, `isHeadless`, `hasMobileApp`, `hasUiSurface`, `codingStyles` e `inventory` con confianza.
- `verification`: `language`, `testCommand`, `lintCommand`, `buildCommand`.
- `governance`: `theme`, `rigidity`, `autoUpdate` y bloque `security`.
- `agents`: proveedor dominante, `fallbackUsed` y política `coldReview`.
- `managedFiles`: inventario de archivos gestionados con SHA-256 y tipo de propiedad (`managed` | `merge` | `preserve-user`).
- `skillsRegistry`: mapa de proveniencia y hashes de skills instalados.

### 5.2 Circuito Cerrado en Tiempo de Ejecución (`.agents/hooks/policy-loader.js`)
Todos los hooks deterministas (`pre-tool-shell-guard.js`, `post-edit-policy-check.js`, `git-commit-guard.js`, `pre-commit-style-guard.js`) resuelven la política efectiva mediante `loadEffectivePolicy(rootDir, overrides)` con precedencia determinista:
1. `overrides` explícitos (argumentos de función / tests)
2. Variables de entorno (`process.env.SHIELD_RIGIDITY`, `ALLOW_TAILWIND`, `AGENT_THEME`, `AUTO_UPDATE`)
3. `.agents/governance.manifest.json`
4. `.agents/project-context.json` (retrocompatibilidad)
5. `.agents/.env`
6. Valores por defecto seguros (`rigidity: 'standard'`, `allowTailwind: false`, `theme: 'standard'`, `autoUpdate: true`).

Esto garantiza que **una política definida en `iss init` es exactamente la misma que STNG ejecuta en `pre-commit` y la misma que `iss doctor` audita**, sin depender de exportar variables de entorno manualmente.

### 5.3 Despliegue Transaccional y Protección de Personalizaciones (`src/transaction.js`)
`iss init` e `iss apply` ejecutan escrituras mediante `executeTransaction()`:
1. **Planificación (`planTransaction`):** compara SHA-256 contra disco y contra `managedFiles` previo:
   - `preserve-user` (`.agents/instincts.md`, `docs/designs/*`): nunca se sobrescribe sin `--force`.
   - `managed` (`Agents.md`, `CLAUDE.md`, `.cursorrules`, `.semgrep.yml`, hooks/rules): si el usuario lo editó manualmente desde el último despliegue, se marca `SKIP_CONFLICT` y **no se sobrescribe** salvo `--force`. (En archivos `.md`, además preserva bloques `<!-- ISS:USER-CUSTOM:START --> ... <!-- ISS:USER-CUSTOM:END -->`).
   - `merge` (`.agents/hooks.json`, `.git/hooks/*`): fusiona hooks custom en `hooks.json` y usa **bloques cercados** (`# >>> ISS-ENTERPRISE MANAGED START ... # <<< ISS-ENTERPRISE MANAGED END`) en Git hooks para convivir con Husky u otros scripts propios.
2. **Backup y Rollback Automático:** respalda archivos modificados en `.agents/.tx-backup.<timestamp>`, ejecuta validación post-escritura (JSON válido de manifiesto, `hooks.json` y MCPs), y ante cualquier fallo restaura el estado previo y elimina archivos recién creados.

### 5.4 Scaffolding Greenfield (`src/scaffolder.js`)
- **Modo offline determinista (por defecto):** genera árboles limpios para Monorepo, Astro Atomic Design, Python RAG, Backend API (FastAPI / Go / Rust / Modular TS) y aplica gobernanza completa.
- **Delegación opt-in (`--official-cli`):** cuando está disponible el binario oficial en `PATH` (`cargo`, `go`, `npm create astro`, `@nestjs/cli`, `create-expo-app`), delega la base del proyecto y luego superpone el manifiesto, contratos y hooks de gobernanza + scorecard inicial.

### 5.5 Specification-Driven Development (SDD) y Trazabilidad (`src/spec-checker.js`)
- `iss spec new <slug>` crea `docs/designs/<slug>.md` con frontmatter (`status: DRAFT -> IN_REVIEW -> APPROVED -> SUPERSEDED`, `target_files`, `test_files`, `verification_commands`) y checklist de requisitos (`- [ ] REQ-001: ...`).
- `iss spec check [--run-tests]` verifica:
  - Existencia en disco de `target_files` y rutas del cuerpo (con exención `NEW`).
  - Existencia de `test_files` y enlace ligero contra `target_files` o `REQ-xxx`.
  - Obsolescencia (*staleness*) si el código se modificó después de aprobar la spec.
  - Con `--run-tests`, ejecuta comandos allowlisted (`node`, `npm`, `pnpm`, `pytest`, `go`, `cargo`, `flutter`, `bun`, `vitest`) sin shell.
- `iss spec review-packet <slug>` genera el paquete JSON aislado `ZERO_CONTEXT_READ_ONLY` para el `Meta-Critic Evaluator`.

### 5.6 Actualizador Seguro con Contrato (`src/updater.js` + `session-auto-update.js`)
- Clona o copia upstream en cuarentena temporal, verifica **4 compuertas de seguridad** (Shell/Path Guard, Semgrep AST, Skill Safety >= 85, Node.js CVE Baseline) y **compatibilidad de contrato ISS–STNG** (rechaza saltos mayores incompatibles de `contractVersion`).
- Preserva `.agents/.env`, `instincts.md`, `audit_log.json`, `project` y `governance` del manifiesto, actualiza `deployedVersion` + `hookChecksums`, crea respaldo `.agents.backup.<ts>` y hace rollback automático si falla el post-test de los hooks.

---

## 6. Subsistema 4: Compliance & Observability (`iss doctor`, Legal, App Store y Commits)

### 6.1 `iss doctor`: Madurez Real, 4 Estados y Scorecard 0–100 (`src/auditor.js` + `src/auditor-checks.js`)
`iss doctor` evalúa **8 áreas** y clasifica cada chequeo en **`PASS`**, **`WARNING`**, **`FAIL`** o **`NOT_VERIFIED`** (nunca presenta una verificación omitida como aprobada):

1. **Manifest & STNG Contract:** validez de `.agents/governance.manifest.json`, compatibilidad de contrato y verificación SHA-256 de cada hook desplegado.
2. **Runtime Integrity:** `.agents/`, baseline CVE de Node.js (18/20/22/24; versiones no catalogadas -> `NOT_VERIFIED`), `framework-lock.json`, `audit_log.json`, `instincts.md`, `project-context.json`.
3. **Hook Execution (Madurez `ABSENT → PRESENT → VALID → EFFECTIVE`):**
   - Hooks de `.agents/hooks.json`: verifica existencia (`PRESENT`), sintaxis con `node --check` (`VALID`) y ejecución real `--test` (`EFFECTIVE`, omitible con `--fast`).
   - Git hooks (`pre-commit`, `commit-msg`, `post-commit`): verifica existencia, bit ejecutable `+x` en POSIX (`FAIL` si falta) e invocación efectiva a `.agents/hooks/*.js`.
4. **Skill Security:** ejecuta realmente `verifySkillIntegrity(..., { minScore: 85 })` y `verifySkillProvenance()` sobre cada skill en `.agents/skills/*`. Reporta `NOT_VERIFIED` si `skillspector` no está instalado.
5. **MCP Configuration:** valida JSON, detecta patrones de inyección (`sh -c`, `$(...)`, `rm -rf`, `curl | sh`) y secretos en texto plano.
6. **Security & Legal Hygiene:** valida drift de Tailwind contra `loadEffectivePolicy()`, cobertura `.gitignore` (`.env*`, `theme.local.json`), secretos en variables cliente (`VITE_*`/`NEXT_PUBLIC_*`/`PUBLIC_*`), sourcemaps en producción, `.semgrep.yml` (reportando `NOT_VERIFIED` si `semgrep` CLI no está instalado), cumplimiento legal (`auditProjectLegalCompliance`) y móvil (`auditAppStoreCompliance`).
7. **SDD Compliance:** integra `auditSpecDrift` (y opcionalmente `--run-spec-tests`).
8. **Model Availability:** reporta honestamente si la flota tiene claves configuradas o usa defaults `UNVERIFIED`.

### 6.2 Guardrails Deterministas en `.agents/hooks/`
- **`pre-tool-shell-guard.js`:** bloquea comandos destructivos (`rm -rf /`, fork bombs, `curl | bash`, `chmod 777`, `DROP DATABASE`, y en `strict` bloquea `git push --force` y `git reset --hard`) y escrituras en `/etc`, `/boot`, `/usr`, `/root`, `.ssh/`, `.gnupg/`, `.env.production` (con normalización anti path-traversal).
- **`edit-circuit-breaker.js`:** detiene bucles infinitos si un mismo archivo se edita más de 5 veces en 10 minutos.
- **`post-edit-policy-check.js`:** prohíbe polling continuo (`setInterval(() => fetch(...))`), controla política Tailwind vs. CSS Modules, secretos en env cliente, sourcemaps, acentos en Markdown español, comillas tipográficas inseguras, `waitForTimeout()` en E2E, y heurísticas KISS (`>400` líneas, anidamiento `>4`, `>5` parámetros, función `>80` líneas, `catch {}` vacío).
- **`post-edit-legal-check.js`:** detecta Google Fonts externas (GDPR), ausencia de verificación de edad en registros (COPPA/GDPR), falta de `List-Unsubscribe` en mailers (CAN-SPAM), falta de aviso DMCA en uploads y exposición de PII/salud.
- **`pre-commit-style-guard.js`:** se activa solo cuando hay superficie UI (`hasUiSurface`); verifica los 20 señales *Anti-AI-Slop* (fondos crema genéricos, `Instrument Serif`, flechas en botones CTA, puntos medios decorativos, `Sparkles`, *card-itis*, `whileInView`/`data-aos`, etc.).
- **`app-store-compliance-guard.js`:** se activa solo en proyectos móviles; bloquea `eas submit`/`fastlane deliver` sin readiness y audita `PrivacyInfo.xcprivacy`, eliminación de cuenta 5.1.1(v), `Info.plist` usage strings, `ITSAppUsesNonExemptEncryption`, Android target API >= 35 y almacenamiento seguro.
- **`git-commit-guard.js`:** valida Conventional Commits (11 tipos Angular + breaking changes `!` / `BREAKING CHANGE:`), rechaza mensajes vagos (`wip`, `cambios`) y registra el resumen diario en `.agents/daily-log/YYYY-MM-DD.md`.
- **`monorepo-cascade-scope.js`:** calcula paquetes downstream afectados usando el DAG real de `package.json` en el monorepo.
- **`audit-log-writer.js`:** registra eventos estructurados en `.agents/audit_log.json` y `.agents/audit_log.md`.

---

## 7. Referencia Completa de Comandos CLI, Flags y Variables de Entorno

### Comandos por Subsistema

| Subsistema | Comando | Descripción |
| :--- | :--- | :--- |
| **Intelligence** | `iss inspect [dir] [--json]` | Escanea stack, workspaces, confianza, arquetipo, flota y MCPs. |
| **Intelligence** | `iss init [dir] [--yes] [--dry-run] [--force] [--init-spec] [--theme=...]` | Entrevista interactiva + despliegue transaccional completo. |
| **Intelligence** | `iss advise [dir] [--yes]` | Diagnostica brechas según etapa (`greenfield`/`construction`/`maintenance`). |
| **Orchestration** | `iss fleet [status\|verify] [dir] [--json]` | Muestra estado del registro de modelos, claves y sondeo Ollama (`verify`). |
| **Orchestration** | `iss mcps [dir\|warmup]` | Genera `.mcp/mcp-servers.config.json` o indexa `codebase-memory-mcp`. |
| **Orchestration** | `iss skills list\|compact\|create <nombre> [dir] [--dry-run]` | Lista, compacta en pilares canónicos o crea un nuevo skill. |
| **Orchestration** | `iss theme [dir] [--theme=standard\|naval\|local]` | Muestra el tema activo, zonas y mapeo de roles. |
| **Governance** | `iss apply [dir] [--dry-run] [--force] [--init-spec] [--theme=...]` | Alias `engage`/`arm`: despliegue no interactivo equivalente a `init --yes`. |
| **Governance** | `iss new <nombre> [dir] [--official-cli]` | Crea proyecto greenfield + gobernanza + scorecard inicial. |
| **Governance** | `iss spec new <slug> \| check [--run-tests] \| review-packet <slug>` | Crea specs SDD, audita deriva/tests o emite paquete Cold Review. |
| **Governance** | `iss update [dir] [--check] [--yes] [--source=...]` | Actualizador consultado con Aduana Cuádruple y contrato ISS–STNG. |
| **Governance** | `iss auto-update [dir] [--check] [--force] [--json]` | Comprobación y actualización automática al inicio de sesión. |
| **Observability** | `iss doctor [dir] [--json] [--fast] [--strict-unverified] [--run-spec-tests] [--no-exit]` | Auditoría integral, madurez de hooks y Scorecard 0–100. |
| **Observability** | `iss legal [dir] [--json] [--no-exit]` | Auditoría legal/privacidad dedicada. |
| **Observability** | `iss app-store [dir] [--deep] [--init-readiness] [--install-playbook] [--json]` | Auditoría de cumplimiento iOS App Store y Google Play. |
| **Observability** | `iss commit-check [--test \| --message "..." \| --commit-msg <file> \| --post-commit]` | Validador de Conventional Commits y logger diario. |

### Variables de Entorno Clave
- `SHIELD_RIGIDITY`: `standard` | `strict` | `fast-track` (sobrescribe el manifiesto).
- `ALLOW_TAILWIND`: `true` | `false` (sobrescribe el manifiesto).
- `AGENT_THEME` / `AGENT_THEME_FILE`: `standard` | `naval` | `local` / ruta a JSON local.
- `AUTO_UPDATE` / `AUTO_UPDATE_MODE` / `AUTO_UPDATE_COOLDOWN_MS` / `FRAMEWORK_UPDATE_SOURCE`.
- Claves de flota: `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `DASHSCOPE_API_KEY`, `OLLAMA_HOST`.

---

## 8. Alcance, Límites y Qué Garantiza (vs. Qué No Garantiza)

La honestidad técnica exige distinguir entre **detección determinista local** y **garantía absoluta**:

1. **Sin `semgrep` ni `skillspector` en `PATH`:** ISS-Enterprise ejecuta reglas heurísticas/regex en Node.js y reporta `NOT_VERIFIED` para el análisis AST/profundo externo. Un `PASS` local no reemplaza un SAST completo ni una auditoría de seguridad en producción.
2. **Disponibilidad de modelos:** sin claves API en el entorno, `iss` usa defaults recomendados marcados como `UNCONFIGURED / UNVERIFIED`. Tampoco realiza llamadas pagas de red salvo que ejecutes explícitamente `iss fleet verify` (solo Ollama local).
3. **Escaneo de skills:** la detección por patrones y Unicode/base64 bloquea vectores conocidos, pero la seguridad real también depende de la proveniencia (`skillsRegistry`) y los permisos del entorno donde corre el agente.
4. **SDD y pruebas:** `iss spec check` valida estructura, rutas y presencia/enlace de `test_files`; la verificación conductual requiere declarar `verification_commands` y ejecutar `--run-tests`.
5. **`.gitignore` vs. historial Git:** verificar que `.env` esté en `.gitignore` no garantiza que un secreto no haya sido commiteado en el pasado; usa herramientas de escaneo de historial si el repo ya tuvo commits previos.

---

## 9. Guías Prácticas y Consejos de Uso por Escenario

### Escenario A: Proyecto existente (Astro, Next.js, NestJS, Python, Go o Rust)
1. Inspecciona primero sin tocar nada:
   ```bash
   npx iss-enterprise inspect .
   ```
2. Simula el despliegue transaccional para revisar qué se creará, fusionará o preservará:
   ```bash
   npx iss-enterprise init --dry-run
   ```
3. Ejecuta la entrevista interactiva real (`iss init`) para capturar invariantes, non-goals y confirmar tecnologías detectadas.
4. Verifica el circuito completo:
   ```bash
   npx iss-enterprise doctor
   ```

### Escenario B: Monorepo con múltiples stacks (Web + API + Mobile)
- `iss inspect` listará cada unidad bajo `apps/*` y `packages/*` con su propia estrategia de estilos.
- Si una dependencia quedó obsoleta en `package.json` raíz, márcala como `deprecated` durante `iss init` (o en `.agents/governance.manifest.json#stack.inventory`) para que no contamine las políticas del resto del workspace.
- Usa `.agents/hooks/monorepo-cascade-scope.js` para calcular el impacto exacto antes de correr tests globales.

### Escenario C: Convivencia con Husky o Hooks Git propios
- `iss apply` / `iss init` nunca borra tu `pre-commit` previo: inserta sus comandos dentro de `# >>> ISS-ENTERPRISE MANAGED START ... # <<< ISS-ENTERPRISE MANAGED END`.
- Si personalizas `Agents.md` o `CLAUDE.md`, envuelve tus secciones propias entre `<!-- ISS:USER-CUSTOM:START -->` y `<!-- ISS:USER-CUSTOM:END -->` (o confía en la detección de conflicto SHA-256 sin `--force`).

### Escenario D: Integración en CI/CD (GitHub Actions / GitLab CI)
- Para velocidad en PRs usa `--fast --json`, o el chequeo completo para validar ejecución real de hooks:
  ```bash
  node ./bin/iss.js doctor --json
  node ./bin/iss.js spec check --run-tests
  ```
- Si tu pipeline exige que no quede ningún área sin verificar, añade `--strict-unverified`.

### Escenario E: Flujo SDD + Cold Review Cross-Model
1. Crea la especificación: `iss spec new pagos-idempotentes`
2. Completa `target_files`, `test_files`, `verification_commands` y requisitos `- [ ] REQ-001: ...`.
3. Genera el paquete aislado para el revisor (`Meta-Critic Evaluator`):
   ```bash
   iss spec review-packet pagos-idempotentes --json
   ```
4. Pasa ese paquete a un modelo de un proveedor distinto al implementador (sin historial previo del chat) antes de marcar `status: APPROVED`.
