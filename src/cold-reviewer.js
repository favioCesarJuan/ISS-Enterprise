/**
 * ==============================================================================
 * 🔎 ISS-ENTERPRISE: ZERO-CONTEXT EXECUTABLE COLD REVIEW ENGINE
 * ==============================================================================
 * Evaluates SDD design specifications inside an isolated read-only packet
 * through deterministic 3-gate checks and optional cross-model LLM critique.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { parseSpecDocument, auditSpecDrift } from './spec-checker.js';

/**
 * Builds an isolated ZERO_CONTEXT_READ_ONLY Cold Review packet for an SDD spec.
 * Contains only the spec, git diffs of target_files, declared test_files, and drift report.
 * @param {string} [rootDir]
 * @param {string} [slug]
 * @returns {import('../types/index.d.ts').ColdReviewPacket}
 */
export function buildColdReviewPacket(rootDir = process.cwd(), slug = '') {
  const root = path.resolve(rootDir);
  const cleanSlug = String(slug || '').replace(/\.md$/i, '');
  const specPath = cleanSlug === 'spec'
    ? path.join(root, 'spec.md')
    : path.join(root, 'docs', 'designs', `${cleanSlug}.md`);

  if (!fs.existsSync(specPath)) {
    throw new Error(`Spec not found at '${path.relative(root, specPath)}'.`);
  }

  const parsed = parseSpecDocument(specPath, root);
  const specContent = fs.readFileSync(specPath, 'utf-8');
  /** @type {Record<string, string>} */
  const targetDiffs = {};
  for (const tf of parsed.meta.target_files) {
    try {
      const diff = execFileSync('git', ['diff', 'HEAD', '--', tf], {
        cwd: root,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore']
      });
      targetDiffs[tf] = diff || '(no uncommitted diff)';
    } catch { /* fallback: git diff unavailable outside repository */
      targetDiffs[tf] = '(git diff unavailable)';
    }
  }

  /** @type {Record<string, string>} */
  const testFiles = {};
  for (const tf of parsed.meta.test_files || []) {
    const abs = path.resolve(root, tf);
    const inside = abs === root || abs.startsWith(root + path.sep);
    if (inside && fs.existsSync(abs)) testFiles[tf] = fs.readFileSync(abs, 'utf-8');
  }

  return {
    isolationMode: 'ZERO_CONTEXT_READ_ONLY',
    specPath: parsed.relPath,
    specContent,
    meta: parsed.meta,
    targetDiffs,
    testFiles,
    driftReport: auditSpecDrift(root),
    promptContract: {
      readOnly: true,
      zeroContext: true,
      requiredVerdictFormat: 'JSON { gate1_paraphrase: "PASS|ABORT", gate2_adversarial: "PASS|ABORT", gate3_readiness: "PASS|ABORT", findings: string[] }'
    }
  };
}

/** @param {string} packetPrompt @returns {Promise<string | null>} */
async function invokeCrossModelCritic(packetPrompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    if (process.env.GEMINI_API_KEY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ contents: [{ parts: [{ text: packetPrompt }] }] })
      });
      if (!res.ok) return null;
      const data = /** @type {any} */ (await res.json());
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
    }
    if (process.env.ANTHROPIC_API_KEY) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        signal: controller.signal,
        body: JSON.stringify({ model: 'claude-sonnet-4-20250514', max_tokens: 600, messages: [{ role: 'user', content: packetPrompt }] })
      });
      if (!res.ok) return null;
      const data = /** @type {any} */ (await res.json());
      return data?.content?.[0]?.text || null;
    }
    if (process.env.OLLAMA_HOST) {
      const base = process.env.OLLAMA_HOST.replace(/\/$/, '');
      const res = await fetch(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ model: process.env.OLLAMA_MODEL || 'llama3.1', prompt: packetPrompt, stream: false })
      });
      if (!res.ok) return null;
      const data = /** @type {any} */ (await res.json());
      return data?.response || null;
    }
    return null;
  } catch { /* fallback: offline or timed-out critic request uses deterministic gates */
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Evaluates a zero-context Cold Review 3-Gate protocol on a specification.
 * @param {string} [rootDir]
 * @param {string} [slug]
 * @param {import('../types/index.d.ts').ColdReviewOptions} [options]
 * @returns {Promise<import('../types/index.d.ts').ColdReviewResult>}
 */
export async function runColdReview(rootDir = process.cwd(), slug = '', options = {}) {
  const root = path.resolve(rootDir);
  const packet = buildColdReviewPacket(root, slug);
  const absSpec = path.resolve(root, packet.specPath);
  const parsed = parseSpecDocument(absSpec, root);

  const hasMeta = Boolean(parsed.hasFrontmatter && packet.meta.id && packet.meta.status);
  const hasObjective = packet.specContent.replace(/^---[\s\S]*?---/, '').trim().length >= 80;
  const gate1Ok = hasMeta && parsed.missingSections.length === 0 && hasObjective;
  const gate1Details = gate1Ok
    ? `Frontmatter valid (${packet.meta.status}) and all 4 required SDD sections populated.`
    : `Missing metadata/sections (${parsed.missingSections.join(', ') || 'frontmatter/objective'}).`;

  const escapesRoot = packet.meta.target_files.some(tf => tf.includes('..'));
  const hasDriftFailures = packet.driftReport.failures.some(f => f.includes(packet.specPath));
  const hasNonGoals = /Out of Scope|Non-Goals/i.test(packet.specContent);
  const gate2Ok = packet.meta.target_files.length > 0 && !escapesRoot && !hasDriftFailures && hasNonGoals;
  const gate2Details = gate2Ok
    ? `Scope bounded (${packet.meta.target_files.length} target file(s), Non-Goals declared, 0 drift errors).`
    : 'Scope missing target_files, missing Non-Goals, path traversal detected, or drift failures present.';

  const declaredTests = packet.meta.test_files || [];
  const declaredCmds = packet.meta.verification_commands || [];
  const missingTests = declaredTests.filter(tf => !(tf in packet.testFiles));
  const gate3Ok = (declaredTests.length > 0 || declaredCmds.length > 0) && missingTests.length === 0;
  const gate3Details = gate3Ok
    ? `Traceability verified (${declaredTests.length} test file(s), ${declaredCmds.length} command(s)).`
    : missingTests.length > 0
      ? `Missing declared test file(s): ${missingTests.join(', ')}.`
      : 'Spec declares neither test_files nor verification_commands.';

  /** @type {import('../types/index.d.ts').ColdReviewGate[]} */
  const gates = [
    { gate: 'Gate 1: Spec Completeness & Paraphrase Readiness', passed: gate1Ok, details: gate1Details },
    { gate: 'Gate 2: Adversarial Scope & Traceability', passed: gate2Ok, details: gate2Details },
    { gate: 'Gate 3: Verification & Security Readiness', passed: gate3Ok, details: gate3Details }
  ];

  let llmVerdict;
  if (options.liveLlm) {
    const prompt = `Zero-Context Read-Only Spec Critic.\n${packet.promptContract.requiredVerdictFormat}\n\nSPEC:\n${packet.specContent.slice(0, 6000)}`;
    llmVerdict = (await invokeCrossModelCritic(prompt)) || 'unavailable_fallback_deterministic';
  }

  return {
    slug: String(slug || packet.meta.id || '').replace(/\.md$/i, ''),
    specPath: packet.specPath,
    verdict: gates.every(g => g.passed) ? 'PASS' : 'ABORT',
    gates,
    ...(llmVerdict ? { llmVerdict } : {}),
    packet
  };
}
