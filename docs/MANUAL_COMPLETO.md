# Manual Técnico Completo de ISS-Enterprise (`v2.6.0`)

> **Intelligent Stack Scaffolding for Enterprise (`iss-enterprise`)**  
> Infraestructura de Gobernanza Multi-Stack, Interoperabilidad Multi-Agente, Hardening de Cadena de Suministro y Auditoría Continua.  
> Runtime **Zero-Build ESM** (`Node.js >= 18.0.0`) · **0 dependencias de runtime** · Tipado estático estricto vía JSDoc + `tsc --noEmit` · Autogobernanza verificada (`0` errores / `0` advertencias).

---

## Índice

1. [Visión General y Posicionamiento (`ISS-Enterprise` + `STNG-framework`)](#1-visión-general-y-posicionamiento-iss-enterprise--stng-framework)
2. [Arquitectura Modular y los 4 Subsistemas](#2-arquitectura-modular-y-los-4-subsistemas)
3. [Subsistema 1: Project Intelligence (Detección, Confianza y Descubrimiento)](#3-subsistema-1-project-intelligence-detección-confianza-y-descubrimiento)
4. [Subsistema 2: Agent Orchestration (Flotas, Cold Review, MCPs, Skills y Temas)](#4-subsistema-2-agent-orchestration-flotas-cold-review-mcps-skills-y-temas)
5. [Subsistema 3: Governance Engine (Manifiesto, Interoperabilidad, Rule Packs, Transacciones y SDD)](#5-subsistema-3-governance-engine-manifiesto-interoperabilidad-rule-packs-transacciones-y-sdd)
6. [Subsistema 4: Compliance & Observability (`iss doctor`, Legal, App Store, Hardening y Commits)](#6-subsistema-4-compliance--observability-iss-doctor-legal-app-store-hardening-y-commits)
7. [Referencia Completa de Comandos CLI, Flags y Variables de Entorno](#7-referencia-completa-de-comandos-cli-flags-y-variables-de-entorno)
8. [Alcance, Límites y Qué Garantiza (vs. Qué No Garantiza)](#8-alcance-límites-y-qué-garantiza-vs-qué-no-garantiza)
9. [Guías Prácticas y Consejos de Uso por Escenario](#9-guías-prácticas-y-consejos-de-uso-por-escenario)

---

## 1. Visión General y Posicionamiento (`ISS-Enterprise` + `STNG-framework`)

**ISS-Enterprise** resuelve el problema previo al arranque de cualquier agente autónomo de código: **cómo preparar, adaptar, proteger y auditar cualquier proyecto de software para que múltiples herramientas de IA (Antigravity, Claude Code, Cursor, Windsurf) operen bajo reglas de ingeniería verificables**, sin imponer una arquitectura universal ni requerir dependencias de runtime en el proyecto destino.

### División de responsabilidades: `ISS-Enterprise` vs. `STNG-framework`

| Capa | Proyecto | Responsabilidad |
| :--- | :--- | :--- |
| **Preparación y Orquestación** | **`ISS-Enterprise`** | Inspecciona el repositorio, entrevista al desarrollador, detecta stacks/workspaces, asigna modelos, compacta skills, genera contratos multi-agente (`Agents.md`, `CLAUDE.md`, `.claude/settings.json`, `.cursorrules`, `.cursor/rules/iss-governance.mdc`, `.windsurfrules`), despliega políticas transaccionalmente y ejecuta `iss doctor` / `iss spec review`. |
| **Ejecución Determinista** | **`STNG-framework`** | Provee los hooks deterministas autocontenidos en `.agents/hooks/`, normalización de payloads (`Antigravity` + `Claude Code`), circuit breaker de ediciones, políticas KISS/legales/estilos configurables, auditoría JSONL y escáner de skills. |

### Principio clave de aislamiento polyglot
Todos los scripts en `.agents/hooks/*.js` son **autocontenidos** (solo consumen módulos nativos `node:*` y utilidades internas dentro de `.agents/hooks/` como `policy-loader.js` y `theme-loader.js`). Nunca importan desde `src/`, permitiendo que proyectos en **Python, Go, Rust, Flutter, Next.js o Astro** ejecuten guardrails locales sin instalar paquetes externos.

---

## 2. Arquitectura Modular y los 4 Subsistemas

ISS-Enterprise organiza toda su configuración en torno a **`.agents/governance.manifest.json`** y cuatro subsistemas modulares (todos bajo la regla estricta KISS: `<= 400` líneas no vacías por módulo, `<= 80` líneas por función, anidamiento `<= 4` y programación negativa con retornos tempranos):

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ 1. PROJECT INTELLIGENCE                                                      │
│    detector.js · advisor.js · advisor-heuristics.js · iss inspect/init/advise│
│    -> Descubre dominio, invariantes, non-goals, workspaces y confianza       │
├──────────────────────────────────────────────────────────────────────────────┤
│ 2. AGENT ORCHESTRATION                                                       │
│    fleet-manager.js · mcp-engine.js · skill-engine.js · themes.js            │
│    -> Asigna roles/modelos, Cold Review cross-model, Tríada MCP y Skills     │
├──────────────────────────────────────────────────────────────────────────────┤
│ 3. GOVERNANCE ENGINE                                                         │
│    manifest.js · transaction.js · generator.js · generator-templates.js      │
│    scaffolder.js · spec-checker.js · cold-reviewer.js · updater.js           │
│    -> Emite contratos multi-agente, Rule Packs, SDD y Cold Review ejecutable │
├──────────────────────────────────────────────────────────────────────────────┤
│ 4. COMPLIANCE & OBSERVABILITY                                                │
│    auditor.js · auditor-checks.js · .agents/hooks/*.js · cli-handlers.js     │
│    -> Evalúa madurez real, scorecard 0-100, legal, store, estilos y commits  │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Subsistema 1: Project Intelligence (Detección, Confianza y Descubrimiento)

### 3.1 Detector Multi-Workspace con Jerarquía de Confianza (`src/detector.js`)
El detector analiza el directorio raíz **y los sub-paquetes bajo `apps/*`, `packages/*`, `services/*` y `libs/*`** (`workspaces`). Cada señal tecnológica recibe un nivel explícito de confianza:

| Estado | Confianza | Significado | Ejemplo |
| :--- | :--- | :--- | :--- |
| **`confirmed`** | `100%` | Confirmada por el desarrollador en `iss init` o `governance.manifest.json`. | Stack confirmado en entrevista. |
| **`active`** | `95%` | Respaldada por archivo de configuración dedicado o script activo. | `astro.config.mjs`, `nest-cli.json`, `Cargo.toml`, `go.mod`, `biome.json`. |
| **`detected`** | `70%` | Presente solo como dependencia declarada (`package.json`, `pyproject.toml`). | `"fastapi"` en `requirements.txt` sin entrypoint aún. |
| **`inferred`** | `60%` | Deducida por heurística de archivos/carpetas. | Archivos `*rag*`, `*ingest*`, `*pipeline*` o `*.py`. |
| **`deprecated`** | `0%` | Marcada como obsoleta por el usuario; se excluye del `techStack` activo. | Librería heredada que ya no debe regir políticas. |

#### Arquetipos soportados
1. `GREENFIELD_EMPTY` — Directorio vacío o nuevo listo para bootstrapping.
2. `FULLSTACK_MONOREPO` — Workspaces (`turbo.json` / `pnpm-workspace.yaml` + `apps/` o `packages/`).
3. `CONTENT_SSG_PORTAL` — Portales estáticos/SSR con Astro.
4. `DATA_PIPELINE_RAG` — Pipelines de datos, scrapers, ETL o RAG en Python.
5. `MOBILE_CROSS_PLATFORM` — Expo, React Native, Flutter o Capacitor (en raíz y `apps/*`).
6. `CHROME_EXTENSION` — Extensiones Web Manifest V2/V3.
7. `SYSTEM_CLI_RUST_GO` — CLIs y utilidades nativas en Rust (`Cargo.toml`) o Go (`go.mod`).
8. `BACKEND_API_ONLY` — Servicios y APIs headless (NestJS, FastAPI, Django, Flask, Go, Rust).
9. `STANDALONE_SCRIPT_PROTOTYPE` — Scripts modulares o prototipos ligeros.

### 3.2 Entrevista de Contexto, Heurísticas y AI Discovery Gate (`src/advisor.js` + `src/advisor-heuristics.js`)
Más allá de las dependencias, `advisor.js` captura la intención de arquitectura:
- **Etapa del ciclo de vida (`greenfield`, `construction`, `maintenance`)**, propósito, dominio vertical, invariantes críticos, exclusiones explícitas (*Non-Goals*), patrón de arquitectura, estructura de carpetas y estrategia de estilos.
- **Investigación autónoma (`[Otra / Personalizada]`):** `investigateCustomChoice()` analiza tecnologías no listadas (Bun, ElysiaJS, FastAPI, Rust, Go, SolidJS, Flutter, Remix, Next.js, Astro, Python, Django, Flask, TS, Node) o genera gobernanza universal *zero-dependency*.
- **AI Discovery Gate:** cuando se usa `iss apply` / `iss init --yes`, `CLAUDE.md` incluye una compuerta inicial solicitando confirmar propósito, invariantes, *non-goals* y comandos reales antes de modificar lógica crítica. Si se re-ejecuta sin `--force`, **preserva el contexto confirmado** y `.agents/instincts.md`.

---

## 4. Subsistema 2: Agent Orchestration (Flotas, Cold Review, MCPs, Skills y Temas)

### 4.1 Registro Desacoplado de Modelos (`config/model-registry.json` + `src/fleet-manager.js`)
- Catálogo externalizado en `config/model-registry.json` (con caché opcional `.agents/.model-registry-cache.json` y overrides `.agents/model-registry.local.json`).
- Clasificación honesta de disponibilidad: `CONFIGURED` (si existe `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY` o `DASHSCOPE_API_KEY`), `DETECTED_LOCAL` (Ollama) o `UNCONFIGURED` (`fallbackUsed: true`, marcado `UNVERIFIED`).
- Con `iss fleet verify`, realiza sondeo opt-in con timeout de 2s contra Ollama local (`/api/tags`).

### 4.2 Flotas Bridge vs. Lower Deck y Cold Review Cross-Model
- Roles de diseño/arquitectura/seguridad (`Lead AI Orchestrator`, `Architecture Lead`, `Security Guardrail`, etc.) -> modelos `HIGH_REASONING`.
- Roles ejecutores (`Test Automation Runner`) -> modelos `FAST_ECONOMY`.
- Cuarentena automática de modelos con contexto `<= 32.768` tokens (`quarantineInSubagent: true`, `chunkLimitLines: 50`).
- **Meta-Critic Evaluator Cross-Model:** selecciona preferentemente un modelo de proveedor distinto al autor bajo aislamiento `ZERO_CONTEXT_READ_ONLY`.

### 4.3 Tríada MCP, Compactación de Skills y Temas (`mcp-engine.js`, `skill-engine.js`, `themes.js`)
- **Tríada MCP (`context7`, `codebase-memory-mcp`, `github`):** añade `chrome-devtools` cuando hay frontend y degrada automáticamente `github` MCP pesado a `github-cli-fallback` (`gh`) en modelos locales pequeños.
- **Skills canónicas y escáner de seguridad:** compacta skills dispersos en 10 dominios canónicos y valida cada `SKILL.md` mediante `scanSkillContent()` (bloqueo de *prompt injection*, exfiltración, caracteres Unicode/bidi invisibles, cargas `base64 | bash` y escalada de privilegios).
- **Temas (`standard`, `naval`, `local`):** terminología funcional por defecto, alias marítimos opcionales de dominio público (`--theme=naval`), o alias privados no versionados en Git (`--theme=local`).

---

## 5. Subsistema 3: Governance Engine (Manifiesto, Interoperabilidad, Rule Packs, Transacciones y SDD)

### 5.1 Governance as Code y Rule Packs (`src/manifest.js` + `.agents/hooks/policy-loader.js`)
El archivo `.agents/governance.manifest.json` (`schemaVersion: "1.0"`) incluye en `v2.6.0`:
- `governance.rulePacks`: lista de paquetes habilitados (`['core', 'security', 'kiss', 'legal', 'appstore', 'ui-slop']`).
- `governance.disabledRules`: lista granular de reglas desactivadas (p. ej. `['NO_RAW_CONSOLE_LOG_PRODUCTION', 'SLOP-14']`).
- **`loadEffectivePolicy(rootDir, overrides)`** resuelve la configuración en orden determinista:
  1. `overrides` explícitos
  2. Variables de entorno (`SHIELD_RIGIDITY`, `ALLOW_TAILWIND`, `AGENT_THEME`, `AUTO_UPDATE`, `ISS_RULE_PACKS`, `DISABLED_RULES`)
  3. `.agents/governance.manifest.json`
  4. `.agents/project-context.json`
  5. `.agents/.env`
  6. Valores por defecto seguros
- **`isRuleActive(ruleId, policy, requiredPack)`** es consultada uniformemente por `post-edit-policy-check.js`, `post-edit-legal-check.js` y `pre-commit-style-guard.js`.

### 5.2 Interoperabilidad Multi-Agente Real (`src/generator-templates.js` + `policy-loader.js`)
En `v2.6.0`, ISS-Enterprise emite contratos nativos reales y normaliza payloads entrantes de herramientas diversas:
1. **`normalizeHookPayload()` y `formatHookOutput()`:** aceptan simultáneamente el formato Antigravity (`{ tool, args }`) y el esquema `PreToolUse` de Claude Code (`{ hook_event_name, tool_name, tool_input }`). Al bloquear, devuelven código de salida `2`, motivo en `stderr` y JSON dual (`{ continue: false, reason, hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason } }`).
2. **`.claude/settings.json`:** generado con matchers `Bash` (`pre-tool-shell-guard.js`, `git-commit-guard.js` y condicionales móviles/UI) y `Write|Edit|MultiEdit` (`pre-tool-shell-guard.js`, `edit-circuit-breaker.js` con modo stdin). Se fusiona (`ownership: 'merge'`) preservando permisos y matchers previos del usuario.
3. **`.cursor/rules/iss-governance.mdc`:** archivo moderno de reglas de Cursor con *frontmatter* (`alwaysApply: true`, `globs: ["**/*"]`), emitido junto a `.cursorrules` por retrocompatibilidad.

### 5.3 Despliegue Transaccional y Scaffolding (`src/transaction.js`, `src/scaffolder.js`)
- Planea diffs por SHA-256 respetando `preserve-user` (`.agents/instincts.md`, `docs/designs/*`), `merge` (`.claude/settings.json`, `.agents/hooks.json`, `.git/hooks/*` con bloques cercados `# >>> ISS-ENTERPRISE MANAGED`) y `managed` (detiene conflictos manuales salvo `--force`).
- Realiza respaldo en `.agents/.tx-backup.<ts>` y ejecuta rollback atómico ante fallos de validación JSON post-escritura.

### 5.4 SDD y Cold Review Ejecutable (`src/spec-checker.js` + `src/cold-reviewer.js`)
- `iss spec new <slug>` crea la especificación SDD en `docs/designs/<slug>.md`.
- `iss spec check [--run-tests]` valida estado, secciones, rutas en disco (con exención `NEW`), obsolescencia y enlace de pruebas.
- **`iss spec review <slug> [--llm] [--json]`:** ejecuta `runColdReview()` en modo aislado `ZERO_CONTEXT_READ_ONLY` con 3 compuertas deterministas:
  1. **Gate 1 (Spec Completeness & Paraphrase Readiness):** valida *frontmatter*, secciones SDD requeridas y objetivo sustantivo.
  2. **Gate 2 (Adversarial Scope & Traceability):** verifica ausencia de errores de deriva, *Non-Goals* explícitos y rutas dentro de la raíz del proyecto.
  3. **Gate 3 (Verification & Security Readiness):** exige `test_files` o `verification_commands` declarados con existencia real en disco.
  - Con `--llm`, si hay `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` u `OLLAMA_HOST`, envía el paquete aislado vía `fetch` nativo (timeout 15s) y degrada de forma segura a los resultados deterministas si está offline.

### 5.5 Actualizador Seguro & Hardening de Cadena de Suministro (`src/updater.js` + `session-auto-update.js`)
- **Modo seguro por defecto para remotos (`v2.6.0`):** cuando `resolveUpdateSource()` apunta a una URL remota (GitHub/SSH), `checkAndAutoUpdate()` se limita a notificar (`status: 'update_available'`) salvo opt-in explícito con `AUTO_UPDATE_REMOTE_APPLY=true` o `--force`. Las actualizaciones desde un repositorio hermano local continúan aplicándose automáticamente tras aprobar la cuarentena.
- **Compuertas de cuarentena ampliadas:** además de Shell/Path Guard, Semgrep AST, Skill Integrity (`>= 85`) y Node.js CVE Baseline, valida **sintaxis real de todos los hooks `.js` mediante `node --check`** y escanea patrones de puerta trasera (*backdoors*: `new Function`/`vm.runIn`, `eval` dinámico, payloads `base64` ejecutados, `curl | sh` y exfiltración completa de `process.env` por red).

---

## 6. Subsistema 4: Compliance & Observability (`iss doctor`, Legal, App Store, Hardening y Commits)

### 6.1 `iss doctor`: Scorecard 0–100 y 4 Estados (`src/auditor.js` + `src/auditor-checks.js`)
Evalúa **8 áreas** clasificando cada control en **`PASS`**, **`WARNING`**, **`FAIL`** o **`NOT_VERIFIED`** y verificando la madurez real de cada hook (`ABSENT -> PRESENT -> VALID -> EFFECTIVE`).

### 6.2 Guardrails Deterministas en `.agents/hooks/`
- **`pre-tool-shell-guard.js`:** bloquea comandos destructivos y escrituras fuera de alcance tanto para payloads Antigravity como Claude Code (`Bash`/`Write`/`Edit`).
- **`edit-circuit-breaker.js`:** bloquea bucles infinitos (`> 5` ediciones sobre el mismo archivo en 10m), ahora también invocable por stdin como hook `PreToolUse`.
- **`post-edit-policy-check.js`:** evita falsos positivos en `NO_TAILWIND_IMPORT` (omite carpetas `test/**`, `*.test.*` y comentarios/literales sueltos anclando imports reales), aplica reglas KISS (`<= 400` líneas, funciones `<= 80` líneas, anidamiento `<= 4`, `<= 5` params, prohibición de `catch {}` silenciosos), anti-polling y acentos/caracteres tipográficos.
- **`post-edit-legal-check.js`:** GDPR fonts, COPPA edad, CAN-SPAM desuscripción, DMCA uploads y protección PII/salud (integrado con `rulePacks` `legal` y `DISABLED_RULES`).
- **`pre-commit-style-guard.js`:** tabla declarativa `SLOP_RULES` (`STYLE-TAILWIND` + 20 señales *Anti-AI-Slop*), activada solo en proyectos con superficie UI y filtrable por `ui-slop` / `DISABLED_RULES`.
- **`app-store-compliance-guard.js`:** compuerta condicional para proyectos iOS/Android (`PrivacyInfo.xcprivacy`, eliminación de cuenta, *purpose strings*, export compliance, Play Target SDK y bloqueo de `eas submit` sin `.app-review-readiness.json`).
- **`git-commit-guard.js`:** Conventional Commits en sus 11 tipos + registro diario en `.agents/daily-log/YYYY-MM-DD.md`.
- **`monorepo-cascade-scope.js`:** impacto transitivo en DAG de workspaces con control de flujo plano.

---

## 7. Referencia Completa de Comandos CLI, Flags y Variables de Entorno

### Comandos por Subsistema

| Subsistema | Comando | Descripción |
| :--- | :--- | :--- |
| **Intelligence** | `iss inspect [dir] [--json]` | Escanea stack, workspaces, confianza, arquetipo, flota y MCPs. |
| **Intelligence** | `iss init [dir] [--yes] [--dry-run] [--force] [--init-spec] [--theme=...]` | Entrevista interactiva + despliegue transaccional completo. |
| **Intelligence** | `iss advise [dir] [--yes]` | Diagnostica brechas según etapa (`greenfield`/`construction`/`maintenance`). |
| **Orchestration** | `iss fleet [status\|verify] [dir] [--json]` | Estado del registro de modelos, claves y sondeo Ollama (`verify`). |
| **Orchestration** | `iss mcps [dir\|warmup]` | Genera `.mcp/mcp-servers.config.json` o indexa `codebase-memory-mcp`. |
| **Orchestration** | `iss skills list\|compact\|create <nombre> [dir] [--dry-run]` | Lista, compacta en pilares canónicos o crea un skill. |
| **Orchestration** | `iss theme [dir] [--theme=standard\|naval\|local]` | Inspecciona el tema activo, zonas y mapeo de roles. |
| **Governance** | `iss apply [dir] [--dry-run] [--force] [--init-spec] [--theme=...]` | Despliegue no interactivo equivalente a `init --yes`. |
| **Governance** | `iss new <nombre> [dir] [--official-cli]` | Crea proyecto greenfield + gobernanza + scorecard inicial. |
| **Governance** | `iss spec new\|check\|review\|review-packet <slug>` | Crea specs SDD, audita deriva, ejecuta **Cold Review 3-Gate** (`--llm`) o emite paquete JSON. |
| **Governance** | `iss update [dir] [--check] [--yes] [--source=...]` | Actualizador consultado con Aduana Cuádruple + AST/syntax checks. |
| **Governance** | `iss auto-update [dir] [--check] [--force] [--json]` | Comprobación al inicio de sesión (notificación segura en orígenes remotos). |
| **Observability** | `iss doctor [dir] [--json] [--fast] [--strict-unverified] [--run-spec-tests]` | Auditoría integral, madurez de hooks y Scorecard 0–100. |
| **Observability** | `iss legal [dir] [--json] [--no-exit]` | Auditoría legal/privacidad dedicada. |
| **Observability** | `iss app-store [dir] [--deep] [--init-readiness] [--install-playbook]` | Auditoría iOS App Store y Google Play. |
| **Observability** | `iss commit-check [--test \| --message "..." \| --commit-msg <file>]` | Validador de Conventional Commits y logger diario. |

### Variables de Entorno Clave
- `SHIELD_RIGIDITY`: `standard` | `strict` | `fast-track`
- `ALLOW_TAILWIND`: `true` | `false`
- `ISS_RULE_PACKS`: lista CSV de packs activos (defecto `core,security,kiss,legal,appstore,ui-slop`)
- `DISABLED_RULES`: lista CSV de IDs de reglas desactivadas (ej. `NO_RAW_CONSOLE_LOG_PRODUCTION,SLOP-14`)
- `AUTO_UPDATE` / `AUTO_UPDATE_MODE` / `AUTO_UPDATE_REMOTE_APPLY` (`false` por defecto) / `AUTO_UPDATE_COOLDOWN_MS` / `FRAMEWORK_UPDATE_SOURCE`
- `AGENT_THEME` / `AGENT_THEME_FILE`: `standard` | `naval` | `local`
- Claves LLM (flota & `iss spec review --llm`): `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `DASHSCOPE_API_KEY`, `OLLAMA_HOST`.

---

## 8. Alcance, Límites y Qué Garantiza (vs. Qué No Garantiza)

1. **Herramientas externas (`semgrep`, `skillspector`):** si no están en `PATH`, se ejecutan chequeos nativos y esas compuertas quedan explícitamente marcadas como `NOT_VERIFIED`.
2. **Interoperabilidad multi-agente:** `ISS-Enterprise` valida estructuralmente los esquemas de `.claude/settings.json`, `permissionDecision: 'deny'` y `.cursor/rules/iss-governance.mdc`; las pruebas dentro de los binarios propietarios externos deben verificarse en el entorno del usuario si cambia la versión del cliente IDE.
3. **Cold Review:** las compuertas 1–3 locales son 100% deterministas y sin red; el análisis crítico con modelo cruzado (`--llm`) requiere credenciales válidas o un demonio Ollama activo.
4. **Auto-actualización segura:** ningún código descargado desde repositorios remotos se aplica automáticamente salvo `AUTO_UPDATE_REMOTE_APPLY=true` o `--force`, mitigando ataques de cadena de suministro sobre repositorios de terceros.
5. **`.gitignore` vs. historial Git:** verificar `.gitignore` protege futuros commits, no elimina secretos ya registrados en el historial previo.

---

## 9. Guías Prácticas y Consejos de Uso por Escenario

### Escenario A: Adopción en proyecto existente (Claude Code, Cursor o Antigravity)
1. Inspecciona primero en solo lectura: `npx iss-enterprise inspect .`
2. Previsualiza cambios transaccionales: `npx iss-enterprise init --dry-run`
3. Aplica la entrevista interactiva real (`iss init`) para generar `.claude/settings.json`, `.cursor/rules/iss-governance.mdc`, `Agents.md` y `.agents/governance.manifest.json`.
4. Audita madurez completa: `npx iss-enterprise doctor`

### Escenario B: Personalización por equipos con Rule Packs
- Para proyectos puramente backend o CLI donde no quieras reglas UI ni legales web, configura en `.agents/governance.manifest.json`:
  ```json
  "governance": {
    "rulePacks": ["core", "security", "kiss"],
    "disabledRules": []
  }
  ```
- O silencia una regla puntual en desarrollo sin editar el código de los hooks:
  ```env
  DISABLED_RULES=KISS_SWALLOWED_ERROR
  ```

### Escenario C: Flujo SDD + Cold Review Automatizado
1. Crea el diseño: `iss spec new pagos-idempotentes`
2. Rellena `target_files`, `test_files`, `verification_commands` y requisitos `- [ ] REQ-001: ...`.
3. Ejecuta las 3 compuertas de validación antes de escribir código:
   ```bash
   node ./bin/iss.js spec review pagos-idempotentes
   node ./bin/iss.js spec review pagos-idempotentes --llm --json
   ```
4. Verifica deriva y ejecución real de tests tras implementar: `node ./bin/iss.js spec check --run-tests`
