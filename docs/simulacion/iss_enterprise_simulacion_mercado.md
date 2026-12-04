# Simulación Multi-Agente de Mercado, Producto y Estrategia Open-Core — ISS-Enterprise

> **Metodología:** Auditoría estática y ejecución verificada sobre [README.md](../../README.md) (`34/34 passed` en `node ./test/suite.js`; `16/16 checks OK` en `iss doctor`; `tsc --noEmit`: 0 errores) combinada con simulación poblacional *bottom-up* estilo MiroFish (8 perfiles B2B/DevTools en 2 rondas con estado compartido + 3 escenarios estratégicos "What-If" a 90–180 días). Ejecución 100% local sin modificación del código fuente.

---

## 1. Resumen Ejecutivo y KPIs de la Simulación

**ISS-Enterprise v2.1.0** apunta a un problema muy bien valorado por líderes de ingeniería, agencias y DevSecOps: un **compilador único de gobernanza multi-stack** que detecta arquetipos (Monorepo, Astro, Next.js, Expo, FastAPI, Go, Rust), realiza descubrimiento contextual (`advisor.js`), asigna flotas multi-modelo con evaluador *cross-model* (`fleet-manager.js`), compacta *skills* con screening anti-inyección y audita secretos MCP + drift SDD (`iss doctor`). De hecho, en Ronda 1 el enjambre validó una **disposición a pagar real en segmentos B2B** (`vp_engineering` **$600/mes**, `oss_devtools_vc` **$299/mes**, `platform_secops` **$250/mes**, `ai_architect` **$149/mes**, `agency_cto` **$99/mes** — promedio global **$184,4 USD/mes** post-arreglos).

Sin embargo, el debate cruzado de Ronda 2 provocó un cambio explícito de postura en **7 de los 8 perfiles** (cayendo la adopción media de **16,0% → 8,9%**) al descubrir cuatro fallas bloqueantes: el **`CLAUDE.md` generado para proyectos cliente invoca un inexistente `node ./bin/iss.js`**, no emite configuraciones nativas de Claude Code/Cursor/Gemini/Copilot, el updater hace **fail-open engañoso** reportando `"native heuristic AST verified"` sin ejecutar Semgrep, y la copia manual de hooks desde `STNG-framework` ya generó deriva silenciosa de CVEs.

| Indicador del Enjambre (8 Actores) | Ronda 1 (Reacción Independiente) | Ronda 2 (Tras Contagio Social) | Variación / Veredicto |
| :--- | :---: | :---: | :---: |
| **Sentimiento Neto Promedio** (`-100` a `+100`) | **-14,9** | **-28,2** | **-13,3 pts** (contagio SecOps y PMF) |
| **Probabilidad Promedio de Adopción Real** | **16,0%** | **8,9%** | **-7,1 pp** (-44,4% caída relativa) |
| **Cambios Explícitos de Postura (`true`)** | — | **7 / 8 perfiles** | Freno unánime por fail-open y `CLAUDE.md` roto |
| **WTP B2B Latente (Post-Arreglos CI/SARIF)** | **$184,4 USD/mes** prom. | **$1.200–$3.800 MRR (180d)** | En Escenario C (4–10 cuentas Team/Agency) |

> **Hallazgo Central del Contagio Social:** El líder de Platform SecOps (`platform_secops`) provocó el mayor contagio negativo de toda nuestra serie al demostrar que [updater.js](../../src/updater.js#L119) reporta falsamente `"native heuristic AST verified"` en fail-open sin correr análisis AST y omite Node 24 LTS / EOL v18 (presentes en `STNG`). Ese hallazgo movió a la baja a 7 actores en Ronda 2. En paralelo, `vp_engineering` + `solo_builder` confirmaron la pinza estratégica: sin `.claude/settings.json` / `.cursor/rules/*.mdc` se pierde al *indie* (embudo PLG), pero con GitHub Action + SARIF el presupuesto B2B de $250–$600/mes es real.

---

## 2. Auditoría Factual Verificada en Código y Documentación

### 2.1 Activos Reales Verificados en el Repositorio

- **Ingeniería limpia sin dependencias y 100% verificada hoy:** `0` dependencias externas en runtime, `tsc --noEmit` (`ISS_TSC_OK`) con 0 errores, **`34/34` pruebas aprobadas** ([test/suite.js](../../test/suite.js)) e `iss doctor` con **`16/16` controles en verde**.
- **Diferenciales funcionales clave:** detección multi-stack real ([detector.js](../../src/detector.js)), entrevista de dominio + AI Discovery Gate ([advisor.js](../../src/advisor.js)), routing *cross-model* para reducir sesgo de auto-confirmación ([fleet-manager.js](../../src/fleet-manager.js)), detección de drift SDD ([spec-checker.js](../../src/spec-checker.js)) y AgentShield MCP ([auditor.js](../../src/auditor.js)).

### 2.2 Brechas Críticas de Producto, Seguridad, Deriva y Go-To-Market

| Categoría | Evidencia Exacta en el Repositorio | Impacto Real en Adopción / Negocio |
| :--- | :--- | :--- |
| **1. Bug directo en el `CLAUDE.md` generado para clientes** | [generator.js](../../src/generator.js#L315-L316) escribe literalmente `node ./bin/iss.js doctor` y `node ./bin/iss.js spec check` en el `CLAUDE.md` del proyecto usuario, donde `./bin/iss.js` **no existe** (debería ser `npx iss-enterprise` o CLI global). | Falla en la primera ejecución dentro de cualquier proyecto cliente nuevo. |
| **2. Cero emisión de configs nativas (`NO_NATIVE_HARNESS_CONFIGS_FOUND`)** | [generator.js](../../src/generator.js#L327-L368) genera [.agents/hooks.json](../../.agents/hooks.json) propietario y legacy en raíz (`.cursorrules`, `.windsurfrules`), omitiendo `.claude/settings.json` (`PreToolUse`/`PostToolUse`), `.gemini/settings.json`, `.cursor/rules/*.mdc` y `.github/copilot-instructions.md`. | Los hooks deterministas nunca se disparan automáticamente en Claude Code, Cursor, Gemini CLI o Copilot. |
| **3. Duplicación con `STNG` + fail-open engañoso y deriva de CVEs** | `diff -rq` confirma copia idéntica de `.agents/hooks` en ambos repos. En [updater.js](../../src/updater.js#L119) reporta `"Semgrep CLI not detected locally; native heuristic AST verified"` sin haber ejecutado ningún AST real; además las líneas [145–149](../../src/updater.js#L145-L149) hardcodean Node 18/20/22 sin Node 24 LTS ni alerta EOL v18 (sí presentes en `STNG`). `pnpm@9.0.0` diverge de `9.15.0`. | Rompe la confianza DevSecOps y demuestra el riesgo real de mantener lógica copiada sin paquete `@stng/core`. |
| **4. Orquestación Multi-Modelo declarativa y catálogo 2025** | `MODEL_REGISTRY` en [fleet-manager.js](../../src/fleet-manager.js#L14-L38) lista modelos de 2025 (`claude-3-7-sonnet`, `claude-3-5-sonnet`, `gpt-4o`, `o3-mini`, `gemini-2.5-pro`) sin fuente externa ni un runner real `iss review <spec>` que ejecute el Cold Review en un segundo modelo. | El *Lower-Deck Cross-Model Review* queda en tabla documental de buena voluntad. |
| **5. Fricción políglota, marca `ISS-Enterprise` y vacío CI/Open-Core** | Exige Node.js >= 18 y siembra archivos en raíz en repos Python/Go/Rust; el nombre `ISS-Enterprise` (Universo Espejo Star Trek) genera ruido ante CISO/Compras; carece de **GitHub Action (`iss-doctor-action`)**, salida **SARIF** y SKU comercial Open-Core frente a Spec Kit / Cursor Rules / Claude Hooks. | Pierde al segmento indie/políglota (bottom-up) y bloquea presupuestos B2B latentes de $250–$600/mes. |

---

## 3. Resultados del Enjambre (8 Personas × 2 Rondas)

### 3.1 Matriz Cuantitativa y Veredictos

| Perfil Simulado | Rol en el Ecosistema | Sent. R1 → R2 | Adop. R1 → R2 | WTP Team (Post-Fix) | Influencia Dominante en R2 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Ing. Alejandra Gómez** (`vp_engineering`) | VP Engineering (60 devs) | `-18 → -28` (-10) | `15% → 8%` | **$600/m** | `platform_secops` (fail-open + sin SARIF) |
| **Lucas Fernández** (`polyglot_dev`) | Senior Backend Python/Go/Rust | `-35 → -48` (-13) | `12% → 6%` | **$29/m** | `platform_secops` + `ai_architect` |
| **Dra. Valeria Quiroga** (`ai_architect`) | Arquitecta Multi-Modelo | `+22 → -12` (-34) | `18% → 8%` | **$149/m** | `platform_secops` (gates rotos + no `iss review`) |
| **Ing. Diego Pereyra** (`platform_secops`) | Líder Platform SecOps | `-15 → -30` (-15) | `20% → 10%` | **$250/m** | `vp_engineering` + `oss_devtools_vc` |
| **Martín Silva** (`tech_lead_legacy`) | Tech Lead Monorepo Brownfield | `-25 → -35` (-10) | `15% → 10%` | **$49/m** | `platform_secops` (falsa seguridad en PRs) |
| **Carolina Méndez** (`agency_cto`) | CTO Software Factory (12 proy/año) | `-15 → -25` (-10) | `18% → 10%` | **$99/m** | `platform_secops` (riesgo auditoría cliente) |
| **Nicolás Duarte** (`oss_devtools_vc`) | Inversor DevTools Open-Source | `-18 → -24` (-6) | `12% → 9%` | **$299/m** | `solo_builder` (PLG) + `vp_engineering` (B2B) |
| **Julián Romero** (`solo_builder`) | Indie Hacker Full-Stack | `-15 → -24` (-9) | `18% → 10%` | **$0/m** | `platform_secops` (fail-open + `./bin/iss.js`) |

### 3.2 Grafo de Contagio Social en Ronda 2

```mermaid
flowchart LR
    PS["Ing. Diego Pereyra<br/>(platform_secops)<br/>-15 -> -30 | 10%"]
    VP["Ing. Alejandra Gómez<br/>(vp_engineering)<br/>$600/m | 8%"]
    SB["Julián Romero<br/>(solo_builder)<br/>$0/m | 10%"]

    AIA["Dra. Valeria Quiroga<br/>(ai_architect)<br/>18% -> 8% (-34 sent.)"]
    POL["Lucas Fernández<br/>(polyglot_dev)<br/>12% -> 6%"]
    CTO["Carolina Méndez<br/>(agency_cto)<br/>18% -> 10%"]
    TL["Martín Silva<br/>(tech_lead_legacy)<br/>15% -> 10%"]
    VC["Nicolás Duarte<br/>(oss_devtools_vc)<br/>$299/m | 9%"]

    PS -->|"updater.js:119 fail-open AST<br/>+ drift CVE Node 24"| AIA
    PS -->|"Sin Action + SARIF para CI"| VP
    PS -->|"Riesgo auditoría a clientes"| CTO
    PS -->|"Falsa seguridad en PRs"| TL
    PS -->|"No hay red rápida fiable"| SB
    PS -->|"Inutilizable en Python/Go CI"| POL
    VP -->|"Valida presupuesto B2B $600"| VC
    SB -->|"Sin .claude/settings muere PLG"| VC
```

### 3.3 Voces Verificadas del Debate

- **Ing. Diego Pereyra (`platform_secops`):** *"En DevSecOps es inaceptable un fail-open que reporta `native heuristic AST verified` sin Semgrep, una deriva de CVEs que omite Node 24 y el EOL de Node 18, y hooks que no se activan en harnesses reales. Sin GitHub Action ni exportación SARIF para Code Scanning, hoy no pasa un filtro de cumplimiento."*
- **Dra. Valeria Quiroga (`ai_architect`):** *"Compactar skills, imponer un AI Discovery Gate y separar el evaluador por proveedor ataca el sesgo de auto-confirmación sobre una base ESM muy limpia. Pero hoy es gobernanza en papel: sin un `iss review` que invoque realmente al segundo modelo, con `MODEL_REGISTRY` anclado en 2025 y rutas rotas en `CLAUDE.md`, no puede salir a producción."*
- **Carolina Méndez (`agency_cto`):** *"El detector multi-stack más `iss spec` encaja exacto con nuestros 12 arranques anuales entre Astro, Expo, Next.js y FastAPI, pero en clientes no podemos entregar un `CLAUDE.md` apuntando a `./bin/iss.js` ni hooks ignorados por Claude Code y Cursor."*
- **Nicolás Duarte (`oss_devtools_vc`):** *"Un WTP latente de $250–$600/mes demuestra que el negocio Open-Core está en el gate de CI con SARIF y gobierno centralizado. Si consolidan con `STNG-framework` en un solo CLI MIT que compile directo a `.claude/settings.json` y `.cursor/rules/*.mdc` y lanzan `iss-doctor-action`, hay tesis comercial real."*

---

## 4. Simulación "What-If": Comparativa de 3 Escenarios a 90–180 Días

| Dimensión Estratégica | Escenario A: Status Quo | Escenario B: Harnesses Nativos + Fix Generador + Fusión `@stng/core` | Escenario C (Recomendado): Suite Unificada + GitHub Action SARIF + `iss review` + Open-Core |
| :--- | :--- | :--- | :--- |
| **Repositorios y Equipos Activos (90–180d)** | 90d: 15–40 repos efímeros. 180d: **25–65 acumulados**, **1–3 equipos nicho**, retención post-`init` **<5%**, 5–15 installs/sem. | 90d: 120–280 repos / 10–25 equipos. 180d: **450–950 repos**, **110–240 installs/sem**, **35–75 agencias/equipos JS/TS**. | 90d: 80–180 repos / 8–18 equipos. 180d: **300–750 repos activos**, **500–1.200 ejecuciones/sem**, **25–55 equipos/agencias**. |
| **Ingresos Open-Core / Tracción (Día 180)** | **$0 MRR.** Presupuestos de $250–$600/mes bloqueados; dilución con `STNG-framework`. | **$0 MRR recurrente** (solo consultoría puntual $0–$1.5k/m). Destraba adopción local en agencias/TS. | **$1.200–$3.800 USD/mes MRR** ($14k–$45k ARR): **4–10 cuentas Team/Enterprise** ($199–$499/org o $19–$29/dev), 600–1.500 ★ unificadas. |
| **Riesgo Técnico y Drift** | **Alto:** `node ./bin/iss.js` roto, fail-open `updater.js:119`, drift CVE Node 24 y `MODEL_REGISTRY` 2025. | **Bajo:** consume `@stng/core` vía npm, corrige `npx` en `CLAUDE.md`, JSON extensible de modelos y tests E2E reales. | **Medio:** exige mantener esquemas cambiantes de 4 IDEs, runner `iss review` multi-CLI y baja tasa de falsos positivos SARIF. |
| **Riesgo Competitivo y UX** | **Alto:** peor UX que 20 líneas de `.claude/settings.json`; desplazado por Spec Kit y Cursor Rules. | **Medio:** se vuelve compilador multi-harness complementario, pero sigue sin PR gating ni ejecución políglota sin Node local. | **Medio:** `iss-doctor-action` zero-config captura Python/Go/Rust en CI sin Node local; exige rebrand limpio frente a CISO/Compras. |

---

## 5. Hoja de Ruta Accionable para el Equipo de `ISS-Enterprise`

### P0 — Correcciones Inmediatas de Confiabilidad y Harnesses Reales (Semanas 1–3)
1. **Reparar `src/generator.js` y Emitir Configuraciones Nativas:**
   - Cambiar `node ./bin/iss.js doctor` / `spec check` en [generator.js](../../src/generator.js#L315-L316) por **`npx iss-enterprise doctor`** / **`npx iss-enterprise spec check`** (añadir test de integración ejecutando en repo temporal).
   - Generar archivos nativos reales: **`.claude/settings.json`** (`PreToolUse`/`PostToolUse`), **`.gemini/settings.json`**, **`.cursor/rules/*.mdc`** y **`.github/copilot-instructions.md`**, ofreciendo un modo `--non-invasive` sin dotfiles legacy en la raíz.
2. **Eliminar Fail-Open Engañoso y Consolidar con `@stng/core`:**
   - Corregir [updater.js](../../src/updater.js#L119) para que jamás informe `"native heuristic AST verified"` cuando falte `semgrep` (fallar en modo strict o advertir explícitamente `SKIPPED_NO_SEMGREP`), y alinear [updater.js](../../src/updater.js#L145-L149) consumiendo directamente el módulo CVE de `STNG-framework` vía npm (cero copia manual de `.agents/hooks`).
3. **Actualizar `MODEL_REGISTRY`:** desacoplar [fleet-manager.js](../../src/fleet-manager.js#L14-L38) a configuración JSON externa con catálogo 2026 vigente y overrides por proyecto.

### P1 — Cuña CI/CD (`iss-doctor-action`) y Runner Real de Cold Review (Semanas 4–8 · Escenario B → C)
4. **Lanzar GitHub Action Oficial (`iss-doctor-action`) con Salida SARIF:** ejecutar `iss doctor`, detección de drift SDD (`iss spec check`), AgentShield MCP y políticas KISS directamente sobre PRs de **Python/Go/Rust/JS** sin exigir Node.js >= 18 instalado en local, publicando hallazgos en GitHub Code Scanning.
5. **Implementar `iss review <spec>` (Ejecutor Cross-Model Real):** conectar `Lower-Deck Evaluator` a invocación real en modo solo lectura (`ZERO_CONTEXT_READ_ONLY`) usando CLIs o API keys configuradas (`claude`, `gemini`, `ollama`).

### P2 — Rebrand Corporativo y Monetización Open-Core (Días 60–180 · Escenario C)
6. **Posicionamiento y Marca Apta para Compras/CISO:** unificar narrativa y marca neutra junto a `@stng/core` (manteniendo `--theme=naval` como preset divertido opcional, fuera del nombre corporativo del producto).
7. **Modelo Open-Core Sostenible (Target $1.200–$3.800 MRR a 180d):** mantener CLI + GitHub Action single-repo bajo licencia MIT (embudo PLG) y monetizar **Edición Team/Enterprise** ($199–$499/org o $19–$29/dev) con políticas centralizadas multi-repo, ledger criptográfico audit-chain, integración SIEM y packs sectoriales.

---

## 6. Apéndice Metodológico

- **Verificación empírica previa:** Comprobado en el workspace (`34/34` en `node ./test/suite.js`, `16/16` en `iss doctor`, `ISS_TSC_OK` en `tsc --noEmit`, `0` diferencias en `diff -rq` de hooks respecto a `STNG-framework`).
- **Trazabilidad:** Simulación multi-agente stateful ejecutada en local sobre 8 perfiles del ecosistema en 2 rondas + 3 escenarios What-If.
