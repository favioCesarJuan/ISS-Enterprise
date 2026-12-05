/**
 * ==============================================================================
 * 🗜️ ISS-ENTERPRISE: DYNAMIC SKILL ENGINE & COMPACTOR
 * ==============================================================================
 * Manages full skill lifecycle:
 * 1. Proactive recommendations based on project archetype.
 * 2. Dynamic skill searching & addition.
 * 3. Scaffolding new custom skills from scratch.
 * 4. Surgical compaction: fuses overlapping skills into 4 to 6 canonical pillars
 *    preventing token bloat, instruction collision, and "Diogenes Syndrome".
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import { getHookLabel } from '../.agents/hooks/theme-loader.js';
import { scanSkillContent, analyzeSkillCapabilities } from '../.agents/hooks/skill-security-scanner.js';

export const CANONICAL_DOMAINS = [
  'security-guardrails',
  'legal-and-compliance-guardrails',
  'app-store-compliance',
  'design-system-and-ui',
  'code-health-and-minimalism',
  'fullstack-architecture',
  'data-engineering-and-rag',
  'workflow-and-coordination',
  'adversarial-meta-review',
  'skill-governance-lifecycle'
];

/**
 * Recommends a lean, compact skill suite tailored to the project archetype.
 * @param {string} archetype ARCHETYPES.*
 * @param {Partial<import('../types/index.d.ts').TechStackFlags>} [techStack]
 * @returns {string[]} List of recommended canonical skills
 */
export function recommendSkillsForArchetype(archetype, techStack = {}) {
  const skills = ['security-guardrails', 'legal-and-compliance-guardrails', 'adversarial-meta-review'];

  switch (archetype) {
    case 'DATA_PIPELINE_RAG':
      skills.push('data-engineering-and-rag');
      skills.push('code-health-and-minimalism');
      skills.push('workflow-and-coordination');
      // Notice: NO UI/CSS skills for data pipelines!
      break;

    case 'CONTENT_SSG_PORTAL':
      skills.push('design-system-and-ui');
      skills.push('modern-web-guidance');
      skills.push('code-health-and-minimalism');
      skills.push('workflow-and-coordination');
      break;

    case 'BACKEND_API_ONLY':
      skills.push('fullstack-architecture');
      skills.push('code-health-and-minimalism');
      skills.push('workflow-and-coordination');
      break;

    case 'MOBILE_CROSS_PLATFORM':
      skills.push('design-system-and-ui');
      skills.push('code-health-and-minimalism');
      skills.push('fullstack-architecture');
      skills.push('workflow-and-coordination');
      skills.push('app-store-compliance');
      break;

    case 'FULLSTACK_MONOREPO':
    default:
      skills.push('design-system-and-ui');
      skills.push('modern-web-guidance');
      skills.push('code-health-and-minimalism');
      skills.push('fullstack-architecture');
      skills.push('workflow-and-coordination');
      skills.push('skill-governance-lifecycle');
      if (techStack?.hasMobileApp || techStack?.hasExpo || techStack?.hasFlutter || techStack?.hasCapacitor) {
        skills.push('app-store-compliance');
      }
      break;
  }

  return skills;
}

/**
 * Creates a new custom skill template with standard YAML frontmatter.
 * @param {string} name
 * @param {string} description
 * @param {string} assignedRole
 * @returns {{ name: string, content: string }}
 */
export function createCustomSkill(name, description = '', assignedRole = 'Systems & Logic Analyst') {
  const slug = name.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const content = `---
name: ${slug}
description: ${description || `Custom tactical skill for ${name} managed by ${assignedRole}.`}
---

# ${name.toUpperCase()} (Owner: ${assignedRole})

## Purpose & Scope
${description || `Specialized operational instructions for ${name}.`}

## Directives & Best Practices
1. **YAGNI & Minimalism**: Prefer native stdlib primitives and surgical diffs.
2. **Quality & Verification**: Every change must be validated by automated tests.
3. **Security Guardrail**: Respect pre-tool shell and path restriction rules.
`;

  return { name: slug, content };
}

/**
 * Physically creates a new skill directory and SKILL.md in targetDir.
 * @param {string} targetDir
 * @param {string} name
 * @param {{ description?: string, officer?: string }} [options]
 * @returns {{ name: string, path: string }}
 */
export function createNewSkill(targetDir, name, options = {}) {
  const skill = createCustomSkill(name, options.description, options.officer);
  const skillDir = path.resolve(targetDir, '.agents/skills', skill.name);
  if (!fs.existsSync(skillDir)) {
    fs.mkdirSync(skillDir, { recursive: true });
  }
  const filePath = path.join(skillDir, 'SKILL.md');
  fs.writeFileSync(filePath, skill.content, 'utf-8');
  return { name: skill.name, path: filePath };
}

/**
 * Validates skill content for malicious prompt injection or credential harvesting.
 * Delegates to the unified deterministic scanner in `.agents/hooks/skill-security-scanner.js`.
 * @param {string} content
 * @returns {{ safe: boolean, reason?: string, capabilities?: string[] }}
 */
export function validateSkillSafety(content = '') {
  const res = scanSkillContent(content, 'SKILL.md');
  const caps = analyzeSkillCapabilities(content);
  if (!res.passed || res.findings.length > 0) {
    const first = res.findings[0];
    if (!res.passed) {
      return {
        safe: false,
        reason: `🚨 ${getHookLabel('guard')}: Malicious prompt pattern detected: ${first.message || first.label}`,
        capabilities: caps.capabilities
      };
    }
  }
  return { safe: true, capabilities: caps.capabilities };
}

/**
 * Compacts and fuses multiple raw skills into the canonical domain set.
 * Detects duplicates, collisions, and merges them into clean pillars.
 * @param {string|Array<import('../types/index.d.ts').SkillFrontmatter>} [inputDirOrList]
 * @param {{ targetDir?: string, writeToDisk?: boolean, dryRun?: boolean }} [options]
 * @returns {import('../types/index.d.ts').CompactedSkillPillar[]}
 */
export function compactAndFuseSkills(inputDirOrList = [], options = {}) {
  /** @type {import('../types/index.d.ts').SkillFrontmatter[]} */
  let rawSkills = [];

  if (typeof inputDirOrList === 'string') {
    const skillsDir = path.resolve(inputDirOrList, '.agents/skills');
    if (fs.existsSync(skillsDir)) {
      const dirs = fs.readdirSync(skillsDir);
      for (const d of dirs) {
        const skillMd = path.join(skillsDir, d, 'SKILL.md');
        if (fs.existsSync(skillMd)) {
          rawSkills.push({
            name: d,
            content: fs.readFileSync(skillMd, 'utf-8')
          });
        }
      }
    }
    if (rawSkills.length === 0) {
      // Default canonical skills fallback
      rawSkills = CANONICAL_DOMAINS.map(d => ({
        name: d,
        content: `# ${d}\nCanonical directives for ${d}`
      }));
    }
  } else if (Array.isArray(inputDirOrList)) {
    rawSkills = inputDirOrList;
  }

  /** @type {Record<string, import('../types/index.d.ts').SkillFrontmatter[]>} */
  const domains = {};

  for (const skill of rawSkills) {
    const safety = validateSkillSafety(skill.content);
    if (!safety.safe) {
      console.warn(`[SKILL SECURITY SCANNER]: Quarantined unsafe skill '${skill.name}': ${safety.reason}`);
      continue;
    }

    const domain = classifySkillToDomain(skill.name, skill.content);
    if (!domains[domain]) {
      domains[domain] = [];
    }
    domains[domain].push(skill);
  }

  /** @type {import('../types/index.d.ts').CompactedSkillPillar[]} */
  const compacted = [];
  for (const [domain, list] of Object.entries(domains)) {
    const fusedDirectives = list.map(s => `### Sub-domain: ${s.name}\n${(s.content || '').replace(/^---[\s\S]*?---/, '').trim()}`).join('\n\n---\n\n');
    const header = `---
name: ${domain}
description: Canonical compacted skill fusing ${list.map(s => s.name).join(', ')}.
---

# 🛡️ ${domain.toUpperCase()} (Compacted Canonical Domain)

${fusedDirectives}
`;
    const baseDir = typeof inputDirOrList === 'string' ? inputDirOrList : (options.targetDir || null);
    if (baseDir && options.writeToDisk !== false && options.dryRun !== true) {
      const targetDir = path.resolve(baseDir, '.agents/skills', domain);
      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'SKILL.md'), header, 'utf-8');
    }

    compacted.push({
      canonicalName: domain,
      domain,
      sourceSkills: list.map(s => s.name),
      fusedContent: header,
      originalCount: list.length
    });
  }

  return compacted;
}

/**
 * Helper to classify a skill into one of the canonical pillars.
 */
export function classifySkillToDomain(name = '', content = '') {
  const text = (name + ' ' + content).toLowerCase();

  if (/app[\s-]?store|play[\s-]?store|google[\s-]?play|privacyinfo|xcprivacy|storekit|testflight|eas[\s-]?(?:submit|build)|mobile[\s-]?(?:submission|review|iap)|bundleidentifier|usage[\s-]?description|account[\s-]?deletion/i.test(text)) {
    return 'app-store-compliance';
  }
  if (/legal|gdpr|coppa|ccpa|hipaa|lgpd|dmca|can-spam|privacy|compliance|takedown|unsubscribe|nis2|ai-act/i.test(text)) {
    return 'legal-and-compliance-guardrails';
  }
  if (/security|semgrep|skillspector|vulnerability|audit|hardening|strix|auth|rls|rate-limit|captcha|turnstile|webhook|sourcemap|https/i.test(text)) {
    return 'security-guardrails';
  }
  if (/design|ui|ux|css|tailwind|style|apple|typography|color|contrast|a11y|seo|sitemap|lighthouse|webp|avif/i.test(text)) {
    return 'design-system-and-ui';
  }
  if (/health|ponytail|minimal|clean|solid|dry|kiss|yagni|refactor|debt|smell/i.test(text)) {
    return 'code-health-and-minimalism';
  }
  if (/\b(?:rag|vector|python|pipeline|scraper|pandas|data|etl|ingest)\b/i.test(text)) {
    return 'data-engineering-and-rag';
  }
  if (/architecture|nest|next|monorepo|turbo|drizzle|orm|database|hosting|deploy|cdn|cache|scalab|monitor|uptime|backup|restore/i.test(text)) {
    return 'fullstack-architecture';
  }
  if (/lifecycle|governance|drift|contract|manifest|charter|vetting/i.test(text)) {
    return 'skill-governance-lifecycle';
  }
  if (/critic|q-continuum|timeline|chaos|evaluator|bias|goldfish|cold-review|adversarial/i.test(text)) {
    return 'adversarial-meta-review';
  }

  return 'workflow-and-coordination';
}
