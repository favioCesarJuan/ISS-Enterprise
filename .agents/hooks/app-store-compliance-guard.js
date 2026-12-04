#!/usr/bin/env node
/** App Store & Google Play Compliance Guard (preToolUse & Audit Hook; MIT Layer 1 + optional ORA-2.3 bridge). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawnSync } from 'node:child_process';
import { getHookLabel } from './theme-loader.js';
import { verifySkillIntegrity } from './skill-security-scanner.js';

const storeLabel = () => getHookLabel('appstore');
const simLabel = () => getHookLabel('sim');

export const APP_STORE_RULES = [
  { id: 'APPSTORE_PRIVACY_MANIFEST_MISSING', name: 'Apple Privacy Manifest (PrivacyInfo.xcprivacy)', platform: 'ios', guideline: 'Apple 5.1.1 / Required Reason API', severity: 'CRITICAL', message: 'Required-reason APIs or native iOS project found without PrivacyInfo.xcprivacy or expo.ios.privacyManifests.', fix: 'Add PrivacyInfo.xcprivacy and/or expo.ios.privacyManifests in app.json.' },
  { id: 'APPSTORE_ACCOUNT_DELETION_MISSING', name: 'In-App Account Deletion Flow', platform: 'both', guideline: 'Apple 5.1.1(v) & Google Play Data Deletion', severity: 'CRITICAL', message: 'Account registration flow detected in mobile app without an in-app account deletion flow.', fix: 'Add an in-app delete-account action + server cascade, or annotate @appstore-no-account-creation.' },
  { id: 'APPSTORE_APP_IDENTIFIERS_MISSING', name: 'Production Bundle ID & Android Package', platform: 'both', guideline: 'App Store Connect / Play Console', severity: 'CRITICAL', message: 'Missing or placeholder iOS bundleIdentifier or Android package in mobile config.', fix: 'Set unique reverse-DNS ios.bundleIdentifier and android.package in app.json.' },
  { id: 'APPSTORE_IOS_PURPOSE_STRINGS', name: 'iOS Permission Purpose Strings', platform: 'ios', guideline: 'Apple 5.1.1(ii)', severity: 'CRITICAL', message: 'Hardware/sensor permissions declared without clear user-facing NS*UsageDescription strings.', fix: 'Add descriptive NS*UsageDescription strings (>=15 chars) and justify Always-Location distinctly.' },
  { id: 'APPSTORE_READINESS_FAILED', name: 'Manual Submission Readiness Attestation', platform: 'both', guideline: 'Pre-Submission Human Checklist', severity: 'CRITICAL', message: '.app-review-readiness.json marks one or more mandatory submission checks as "fail".', fix: 'Resolve failing manual checks and update .app-review-readiness.json before submitting.' },
  { id: 'APPSTORE_IOS_EXPORT_COMPLIANCE', name: 'iOS Export Compliance Key', platform: 'ios', guideline: 'Apple Export Compliance', severity: 'HIGH', message: 'ITSAppUsesNonExemptEncryption is not configured in Info.plist or expo.ios.infoPlist.', fix: 'Set expo.ios.infoPlist.ITSAppUsesNonExemptEncryption (false for standard HTTPS/TLS).' },
  { id: 'APPSTORE_ANDROID_DEPRECATED_PERMISSIONS', name: 'Android Target SDK & Restricted Permissions', platform: 'android', guideline: 'Google Play Target API & Permissions', severity: 'HIGH', message: 'Restricted/deprecated Android permissions or targetSdkVersion below 35 detected.', fix: 'Remove READ_EXTERNAL_STORAGE/WRITE_EXTERNAL_STORAGE or restricted permissions and target API >= 35.' },
  { id: 'APPSTORE_EXTERNAL_PAYMENT_RISK', name: 'Digital Goods vs. External Payment Checkout', platform: 'both', guideline: 'Apple 3.1.1 & Google Play Billing', severity: 'HIGH', message: 'External payment SDK/portal detected in mobile app without StoreKit/IAP or physical-goods exemption.', fix: 'Use StoreKit/Play Billing for digital goods or add // @appstore-exempt-physical-goods for physical goods.' },
  { id: 'APPSTORE_PRIVACY_POLICY_MISSING', name: 'In-App Privacy Policy Reference', platform: 'both', guideline: 'Apple 5.1.1 & Play Data Safety', severity: 'HIGH', message: 'No Privacy Policy link or reference found inside mobile app sources or config.', fix: 'Publish a Privacy Policy URL and link it inside mobile settings/signup and store metadata.' },
  { id: 'APPSTORE_PLACEHOLDER_CONTENT', name: 'Placeholder Brand/Text Detection', platform: 'both', guideline: 'Apple 2.1 / Metadata Quality', severity: 'HIGH', message: 'Generic mobile app name/slug ("mobile"/"app") or placeholder text detected.', fix: 'Set real branding in app.json and remove placeholder strings (lorem ipsum, example.com).' },
  { id: 'APPSTORE_MOBILE_SENSITIVE_STORAGE', name: 'Unencrypted Mobile Sensitive Storage', platform: 'both', guideline: 'Mobile Privacy & Data Safety', severity: 'HIGH', message: 'Sensitive tokens or PII/health keys written to plain AsyncStorage/localStorage.', fix: 'Use SecureStore/Keychain or encrypted SQLite for tokens and sensitive personal/health data.' },
  { id: 'APPSTORE_READINESS_UNATTESTED', name: 'Manual Readiness Checks Unattested', platform: 'both', guideline: 'Static Scan Boundary', severity: 'WARNING', message: 'No .app-review-readiness.json found; static scan cannot prove demo account, live backend, or screenshots.', fix: 'Run `stng app-store --init-readiness` (or `iss app-store --init-readiness`) and record manual checks.' }
];

const SHELL_TOOLS = new Set(['run_command', 'bash', 'execute_command', 'shell', 'run_shell_command', 'powershell', 'execute_bash', 'run_terminal_command', 'execute', 'launch-process', 'execute_pwsh', 'execute_cmd']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.expo', '.turbo', 'target', 'Pods', 'DerivedData', '__pycache__', '.agents']);
const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.dart', '.swift', '.kt', '.java', '.m', '.json']);
const REQUIRED_REASON_DEPS = ['expo-secure-store', 'expo-sqlite', 'expo-localization', 'expo-file-system', '@react-native-async-storage/async-storage', 'react-native-device-info'];
const RESTRICTED_AND_PERMS = ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'REQUEST_INSTALL_PACKAGES', 'QUERY_ALL_PACKAGES', 'READ_SMS', 'READ_CALL_LOG'];

const PKG_INSTALL_SEG_REGEX = /^(?:npm|pnpm|yarn|bun|brew|pip3?|gem|cargo)\s+(?:install|add|i|uninstall|remove)\b/i;
const SUBMIT_CMD_REGEX = /\b(?:eas(?:\s+--?[a-z0-9-]+(?:[=\s][^\s;&|]+)?)*\s+(?:submit|build)|fastlane\s+(?:run\s+|(?:ios|android|mac)\s+)?(?:deliver|pilot|supply|submit|release|beta|deploy|production|prod|publish|appstore|testflight|upload_to_[a-z_]+)|xcrun\s+(?:altool|notarytool)|xcodebuild\b[^;&|]*\barchive\b|gradlew?\b[^;&|]*(?:bundleRelease|assembleRelease|publish[a-zA-Z]*(?:Bundle|Apk|Apps)|promote[a-zA-Z]*Artifact)|flutter\s+build\s+(?:ipa|appbundle|apk|ios)|expo\s+(?:submit|upload:(?:ios|android)|build:(?:ios|android))|cap\s+build|tauri\s+(?:ios|android)\s+build|asc\s+(?:builds?\s+upload|submissions?\s+(?:create|submit)|review-submissions?)|app-store-connect\s+publish)\b/i;
const SIGNUP_REGEX = /(?:createUserWithEmailAndPassword|supabase\.auth\.signUp|['"`]\/(?:api\/)?auth\/register|\bconst\s+handleRegister\b|function\s+handleRegister|\bauthService\.register\s*\(|\bRegisterScreen\b|\bSignUp\b)/i;
const DELETE_ACCT_REGEX = /(?:deleteAccount|delete_account|deleteUser|removeAccount|eliminar\s*Cuenta|eliminar_?cuenta|closeAccount|deactivateAccount|@appstore-no-account-creation)/i;
const EXT_PAY_REGEX = /(?:stripe\.com|stripePortal|@stripe\/stripe-react-native|initPaymentSheet|mercadopago|paypal|checkout\.sessions)/i;
const IAP_REGEX = /(?:StoreKit|react-native-iap|react-native-purchases|RevenueCat|Purchases\.purchase|@appstore-exempt-physical-goods)/i;
const PRIVACY_REF_REGEX = /(?:privacy\s*policy|pol[ií]tica\s+de\s+privacidad|privacyUrl|privacy_policy|\/privacy\b|\/privacidad\b)/i;
const PLACEHOLDER_REGEX = /(?:lorem\s+ipsum|https?:\/\/example\.com|todo:\s*replace|dummy\s+text)/i;
const SENSITIVE_STORAGE_REGEX = /(?:localStorage|AsyncStorage|\bstorage)\.setItem\s*\([\s\S]{0,120}?(?:token|secret|password|passwd|patient|diagnosis|dni|outbox|session)/i;
const SAFE_STORAGE_ANNOT_REGEX = /(?:SecureStore|Encrypted|@appstore-storage-exempt)/i;

/** @param {string} p @returns {Record<string, any> | null} */
function readJsonSafe(p) {
  if (!fs.existsSync(p)) return null;
  try { const d = JSON.parse(fs.readFileSync(p, 'utf-8')); return d && typeof d === 'object' ? d : null; }
  catch { return null; /* fallback: malformed JSON */ }
}

/** @param {string} p @returns {string} */
function readTextSafe(p) {
  try { return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : ''; }
  catch { return ''; /* fallback: unreadable file */ }
}

/** @param {string} root @returns {Record<string, string>} */
function readAgentEnv(root) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of readTextSafe(path.join(root, '.agents', '.env')).split(/\r?\n/)) {
    const t = line.trim();
    const eq = t && !t.startsWith('#') ? t.indexOf('=') : -1;
    if (eq > 0) out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

/** @param {string} ruleId @param {string} targetRel @param {string} file @param {string} [customMsg] @returns {import('../../types/index.d.ts').AppStoreFinding} */
function makeFinding(ruleId, targetRel, file, customMsg) {
  const rule = APP_STORE_RULES.find(r => r.id === ruleId) || APP_STORE_RULES[0];
  return { ruleId: rule.id, platform: rule.platform, guideline: rule.guideline, severity: rule.severity, target: targetRel, file, message: customMsg || rule.message, fix: rule.fix };
}

/** @param {string} dir @param {string} relPath @returns {import('../../types/index.d.ts').MobileAppTarget | null} */
function inspectMobileDirectory(dir, relPath) {
  const pkg = readJsonSafe(path.join(dir, 'package.json'));
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const appJson = readJsonSafe(path.join(dir, 'app.json'));
  const hasExpoCfg = Boolean(appJson?.expo) || ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs', 'eas.json'].some(f => fs.existsSync(path.join(dir, f)));
  const hasRnDeps = 'expo' in deps || 'react-native' in deps;
  const hasFlutter = fs.existsSync(path.join(dir, 'pubspec.yaml')) && /\bflutter\s*:/m.test(readTextSafe(path.join(dir, 'pubspec.yaml')));
  const hasCap = ['capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.json'].some(f => fs.existsSync(path.join(dir, f)));
  const hasNativeIos = fs.existsSync(path.join(dir, 'ios')) || fs.existsSync(path.join(dir, 'Info.plist'));
  const hasNativeAndroid = fs.existsSync(path.join(dir, 'android')) || fs.existsSync(path.join(dir, 'AndroidManifest.xml'));
  if (!hasExpoCfg && !hasRnDeps && !hasFlutter && !hasCap && !hasNativeIos && !hasNativeAndroid) return null;

  const framework = hasFlutter ? 'Flutter' : hasCap ? 'Capacitor' : hasExpoCfg || 'expo' in deps ? 'Expo' : hasRnDeps ? 'ReactNative' : 'Native';
  /** @type {Array<'ios'|'android'>} */
  const platforms = [];
  const cfgPlats = Array.isArray(appJson?.expo?.platforms) ? appJson.expo.platforms : [];
  if (appJson?.expo?.ios || hasNativeIos || hasFlutter || hasCap || cfgPlats.includes('ios') || hasRnDeps) platforms.push('ios');
  if (appJson?.expo?.android || hasNativeAndroid || hasFlutter || hasCap || cfgPlats.includes('android') || hasRnDeps) platforms.push('android');
  if (platforms.length === 0) platforms.push('ios', 'android');
  return { relPath, absPath: dir, framework, platforms, hasNativeIos, hasNativeAndroid, hasExpoConfig: hasExpoCfg };
}

/** @param {string} [rootDir] @returns {import('../../types/index.d.ts').MobileAppTarget[]} */
export function detectMobileAppTargets(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  if (!fs.existsSync(root)) return [];
  /** @type {import('../../types/index.d.ts').MobileAppTarget[]} */
  const targets = [];
  for (const parent of ['apps', 'packages']) {
    const pDir = path.join(root, parent);
    if (!fs.existsSync(pDir) || !fs.statSync(pDir).isDirectory()) continue;
    for (const ent of fs.readdirSync(pDir, { withFileTypes: true })) {
      if (ent.isDirectory() && !SKIP_DIRS.has(ent.name)) {
        const hit = inspectMobileDirectory(path.join(pDir, ent.name), `${parent}/${ent.name}`);
        if (hit) targets.push(hit);
      }
    }
  }
  const rootTarget = inspectMobileDirectory(root, '.');
  if (rootTarget) {
    const rootPkg = readJsonSafe(path.join(root, 'package.json'));
    const rootDeps = { ...(rootPkg?.dependencies || {}), ...(rootPkg?.devDependencies || {}) };
    const isRealRoot = 'expo' in rootDeps || 'react-native' in rootDeps || rootTarget.hasNativeIos || rootTarget.hasNativeAndroid || rootTarget.framework === 'Flutter' || rootTarget.framework === 'Capacitor';
    if (targets.length === 0 || isRealRoot) targets.push(rootTarget);
  }
  return targets;
}

/** @param {string} root @returns {string[]} */
function detectDesktopMacosTargets(root) {
  /** @type {string[]} */
  const out = [];
  const appsDir = path.join(root, 'apps');
  const candidates = ['.'];
  if (fs.existsSync(appsDir) && fs.statSync(appsDir).isDirectory()) {
    for (const e of fs.readdirSync(appsDir, { withFileTypes: true })) if (e.isDirectory()) candidates.push(`apps/${e.name}`);
  }
  for (const rel of candidates) {
    const cfg = readJsonSafe(path.join(root, rel, 'src-tauri', 'tauri.conf.json'));
    if (cfg?.bundle?.macOS || cfg?.tauri?.bundle?.macOS) out.push(rel === '.' ? 'src-tauri' : `${rel}/src-tauri`);
  }
  return out;
}

/** @param {string} [rootDir] @returns {boolean} */
export function hasMobileAppSurface(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  if (process.env.APP_STORE_COMPLIANCE === 'true' || readAgentEnv(root).APP_STORE_COMPLIANCE === 'true') return true;
  return detectMobileAppTargets(root).length > 0;
}

/** @param {string} [rootDir] @returns {import('../../types/index.d.ts').UpstreamPlaybookInfo} */
export function resolveUpstreamPlaybook(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const home = os.homedir();
  const candidates = [process.env.APP_STORE_COMPLIANCE_DIR || readAgentEnv(root).APP_STORE_COMPLIANCE_DIR, path.join(home, '.config', 'agent-governance', 'tools', 'app-store-compliance'), path.join(home, 'repositories', 'app-store-compliance'), path.join(home, '.local', 'share', 'app-store-compliance')].filter(Boolean);
  for (const cand of candidates) {
    try {
      if (!cand || !fs.existsSync(cand)) continue;
      const rootReal = fs.realpathSync(cand);
      const guardPath = path.join(rootReal, 'agent-os', 'hooks', 'app-store-compliance-guard.sh');
      if (!fs.existsSync(guardPath)) continue;
      const guardReal = fs.realpathSync(guardPath);
      if (!guardReal.startsWith(rootReal + path.sep)) continue;
      return { installed: true, rootDir: rootReal, guardPath: guardReal, version: readTextSafe(path.join(rootReal, 'VERSION')).trim() || 'unknown', license: 'LicenseRef-OpenRoots-ORA-2.3' };
    } catch { /* fallback: try next candidate */ }
  }
  return { installed: false, rootDir: null, guardPath: null, version: null, license: 'LicenseRef-OpenRoots-ORA-2.3' };
}

/** @param {string} targetDir @param {import('../../types/index.d.ts').UpstreamPlaybookInfo} [playbook] */
export function runUpstreamPlaybookGuard(targetDir, playbook) {
  const pb = playbook || resolveUpstreamPlaybook(targetDir);
  if (!pb.installed || !pb.guardPath) return { ran: false, status: -1, critical: 0, high: 0, medium: 0, verdictLine: 'Playbook not installed', rulePackLine: '' };
  const run = spawnSync('bash', [pb.guardPath, path.resolve(targetDir)], { encoding: 'utf-8', timeout: 45000 });
  const text = `${run.stdout || ''}\n${run.stderr || ''}`;
  const sum = text.match(/Summary\.\s*critical=(\d+)\s+high=(\d+)\s+medium=(\d+)/);
  return { ran: true, status: run.status ?? 1, critical: sum ? Number(sum[1]) : 0, high: sum ? Number(sum[2]) : 0, medium: sum ? Number(sum[3]) : 0, verdictLine: (text.match(/^(?:BLOCKED\.|CLEAR\.|NOT CHECKED\.).*$/m) || [`Exit ${run.status ?? 1}`])[0], rulePackLine: (text.match(/^Rule pack\..*$/m) || [''])[0] };
}

/** @param {string} targetDir */
function collectMobileArtifacts(targetDir) {
  /** @type {{ codeFiles: string[], plists: string[], privacyManifests: string[], manifests: string[], gradles: string[] }} */
  const res = { codeFiles: [], plists: [], privacyManifests: [], manifests: [], gradles: [] };
  /** @param {string} dir @param {number} depth */
  function walk(dir, depth) {
    if (depth > 6) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; /* fallback: unreadable dir */ }
    for (const ent of entries) {
      if (SKIP_DIRS.has(ent.name) || ent.name.startsWith('.agents.backup.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (!/^(?:test|tests|__tests__|e2e)$/i.test(ent.name)) walk(full, depth + 1); continue; }
      if (!ent.isFile()) continue;
      if (ent.name === 'Info.plist') res.plists.push(full);
      else if (ent.name === 'PrivacyInfo.xcprivacy') res.privacyManifests.push(full);
      else if (ent.name === 'AndroidManifest.xml') res.manifests.push(full);
      else if (/^build\.gradle(?:\.kts)?$/.test(ent.name)) res.gradles.push(full);
      else if (CODE_EXTS.has(path.extname(ent.name).toLowerCase()) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(ent.name)) res.codeFiles.push(full);
    }
  }
  walk(targetDir, 0);
  return res;
}

/** @param {import('../../types/index.d.ts').MobileAppTarget} target @returns {import('../../types/index.d.ts').AppStoreFinding[]} */
function auditSingleMobileTarget(target) {
  /** @type {import('../../types/index.d.ts').AppStoreFinding[]} */
  const findings = [];
  const pkg = readJsonSafe(path.join(target.absPath, 'package.json'));
  const allDeps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const expoCfg = readJsonSafe(path.join(target.absPath, 'app.json'))?.expo || {};
  const art = collectMobileArtifacts(target.absPath);
  const cfgRel = fs.existsSync(path.join(target.absPath, 'app.json')) ? `${target.relPath}/app.json` : target.relPath;
  const isBadId = (/** @type {string} */ v) => !v || /^com\.(?:example|anonymous|test)\b/i.test(v);

  if ((target.framework === 'Expo' || target.framework === 'ReactNative') && ((target.platforms.includes('ios') && !target.hasNativeIos && isBadId(String(expoCfg?.ios?.bundleIdentifier || ''))) || (target.platforms.includes('android') && !target.hasNativeAndroid && isBadId(String(expoCfg?.android?.package || ''))))) {
    findings.push(makeFinding('APPSTORE_APP_IDENTIFIERS_MISSING', target.relPath, cfgRel));
  }
  if (/^(?:mobile|app)$/i.test(String(expoCfg?.name || '').trim())) findings.push(makeFinding('APPSTORE_PLACEHOLDER_CONTENT', target.relPath, cfgRel, `Expo app.json uses generic name "${expoCfg?.name}".`));
  if (target.platforms.includes('ios') && (target.hasNativeIos || REQUIRED_REASON_DEPS.some(d => d in allDeps)) && art.privacyManifests.length === 0 && !expoCfg?.ios?.privacyManifests) {
    findings.push(makeFinding('APPSTORE_PRIVACY_MANIFEST_MISSING', target.relPath, cfgRel));
  }
  if (target.platforms.includes('ios') && !expoCfg?.ios?.infoPlist?.hasOwnProperty('ITSAppUsesNonExemptEncryption') && !art.plists.some(p => readTextSafe(p).includes('ITSAppUsesNonExemptEncryption'))) {
    findings.push(makeFinding('APPSTORE_IOS_EXPORT_COMPLIANCE', target.relPath, cfgRel));
  }

  const infoPlist = expoCfg?.ios?.infoPlist || {};
  const plugStr = JSON.stringify(expoCfg?.plugins || []);
  const needCam = 'expo-camera' in allDeps || plugStr.includes('expo-camera') || Boolean(expoCfg?.android?.permissions?.includes('CAMERA'));
  const needLoc = 'expo-location' in allDeps || plugStr.includes('expo-location') || Boolean(expoCfg?.android?.permissions?.some((/** @type {string} */ p) => p.includes('LOCATION')));
  const plistTxt = art.plists.map(readTextSafe).join('\n');
  const hasCamStr = /cameraPermission|NSCameraUsageDescription/.test(plugStr) || String(infoPlist.NSCameraUsageDescription || '').length >= 15 || /NSCameraUsageDescription/.test(plistTxt);
  const hasLocStr = /locationWhenInUsePermission|NSLocationWhenInUseUsageDescription/.test(plugStr) || String(infoPlist.NSLocationWhenInUseUsageDescription || '').length >= 15 || /NSLocationWhenInUseUsageDescription/.test(plistTxt);
  const badAlways = Boolean(infoPlist.NSLocationWhenInUseUsageDescription && infoPlist.NSLocationAlwaysAndWhenInUseUsageDescription === infoPlist.NSLocationWhenInUseUsageDescription);
  if (target.platforms.includes('ios') && ((needCam && !hasCamStr) || (needLoc && !hasLocStr) || badAlways)) {
    findings.push(makeFinding('APPSTORE_IOS_PURPOSE_STRINGS', target.relPath, cfgRel, badAlways ? 'NSLocationAlwaysAndWhenInUseUsageDescription duplicates foreground text without justifying Always background location.' : undefined));
  }

  const andPerms = [...(Array.isArray(expoCfg?.android?.permissions) ? expoCfg.android.permissions : []), ...art.manifests.map(readTextSafe)];
  const restrictedFound = RESTRICTED_AND_PERMS.find(p => andPerms.some(s => String(s).includes(p)));
  const sdkMatch = `${plugStr}\n${art.gradles.map(readTextSafe).join('\n')}`.match(/targetSdkVersion["']?\s*[:=]\s*(\d+)/);
  if (target.platforms.includes('android') && (restrictedFound || (sdkMatch && Number(sdkMatch[1]) < 35))) {
    findings.push(makeFinding('APPSTORE_ANDROID_DEPRECATED_PERMISSIONS', target.relPath, cfgRel, restrictedFound ? `Restricted/deprecated Android permission declared: ${restrictedFound}.` : `Android targetSdkVersion ${sdkMatch?.[1]} is below API 35.`));
  }

  const readiness = readJsonSafe(path.join(target.absPath, '.app-review-readiness.json'));
  if (!readiness) findings.push(makeFinding('APPSTORE_READINESS_UNATTESTED', target.relPath, `${target.relPath}/.app-review-readiness.json`));
  else if (Object.values(readiness.checks || readiness).some(v => String(v?.status ?? v).toLowerCase() === 'fail')) findings.push(makeFinding('APPSTORE_READINESS_FAILED', target.relPath, `${target.relPath}/.app-review-readiness.json`));

  let signupFile = ''; let hasDelete = false; let payFile = ''; let hasIap = false;
  let hasPrivacy = PRIVACY_REF_REGEX.test(JSON.stringify(expoCfg));
  let placeholderFile = ''; let sensitiveFile = '';
  for (const full of art.codeFiles) {
    const raw = readTextSafe(full);
    const rel = `${target.relPath}/${path.relative(target.absPath, full).replace(/\\/g, '/')}`;
    if (!signupFile && SIGNUP_REGEX.test(raw)) signupFile = rel;
    if (!hasDelete && DELETE_ACCT_REGEX.test(raw)) hasDelete = true;
    if (!payFile && EXT_PAY_REGEX.test(raw)) payFile = rel;
    if (!hasIap && IAP_REGEX.test(raw)) hasIap = true;
    if (!hasPrivacy && PRIVACY_REF_REGEX.test(raw)) hasPrivacy = true;
    if (!placeholderFile && PLACEHOLDER_REGEX.test(raw)) placeholderFile = rel;
    if (!sensitiveFile && SENSITIVE_STORAGE_REGEX.test(raw) && !SAFE_STORAGE_ANNOT_REGEX.test(raw)) sensitiveFile = rel;
  }
  if (signupFile && !hasDelete) findings.push(makeFinding('APPSTORE_ACCOUNT_DELETION_MISSING', target.relPath, signupFile));
  if (payFile && !hasIap) findings.push(makeFinding('APPSTORE_EXTERNAL_PAYMENT_RISK', target.relPath, payFile));
  if (!hasPrivacy) findings.push(makeFinding('APPSTORE_PRIVACY_POLICY_MISSING', target.relPath, target.relPath));
  if (placeholderFile) findings.push(makeFinding('APPSTORE_PLACEHOLDER_CONTENT', target.relPath, placeholderFile));
  if (sensitiveFile) findings.push(makeFinding('APPSTORE_MOBILE_SENSITIVE_STORAGE', target.relPath, sensitiveFile));
  return findings;
}

/** @param {string} [rootDir] @param {{ deep?: boolean }} [options] @returns {import('../../types/index.d.ts').AppStoreAuditReport} */
export function auditAppStoreCompliance(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const targets = detectMobileAppTargets(root);
  const desktopMacosTargets = detectDesktopMacosTargets(root);
  const upstreamPlaybook = resolveUpstreamPlaybook(root);
  /** @type {import('../../types/index.d.ts').AppStoreFinding[]} */
  const issues = [];
  /** @type {Array<{ target: string, status: number, critical: number, high: number, medium: number, verdictLine: string }>} */
  const deepResults = [];
  for (const target of targets) {
    issues.push(...auditSingleMobileTarget(target));
    if (options.deep && upstreamPlaybook.installed) {
      const r = runUpstreamPlaybookGuard(target.absPath, upstreamPlaybook);
      deepResults.push({ target: target.relPath, status: r.status, critical: r.critical, high: r.high, medium: r.medium, verdictLine: r.verdictLine });
    }
  }
  const criticalCount = issues.filter(i => i.severity === 'CRITICAL').length;
  const highCount = issues.filter(i => i.severity === 'HIGH').length;
  const warningCount = issues.filter(i => i.severity === 'WARNING').length;
  const passed = targets.length === 0 ? ['App Store compliance check ready (no mobile app surface detected).'] : [`Detected ${targets.length} mobile target(s): ${targets.map(t => `${t.relPath} (${t.framework})`).join(', ')}.`];
  const warnings = issues.filter(i => i.severity !== 'CRITICAL').map(i => `[${i.severity}] ${i.ruleId} (${i.file}): ${i.message}`);
  const failures = issues.filter(i => i.severity === 'CRITICAL').map(i => `[CRITICAL] ${i.ruleId} (${i.file}): ${i.message}`);
  if (desktopMacosTargets.length > 0) warnings.push(`[INFO] Desktop macOS bundle detected at ${desktopMacosTargets.join(', ')} (notarization applies outside MAS).`);
  return { targetDir: root, mobileSurfaceDetected: targets.length > 0, targets, desktopMacosTargets, ok: criticalCount === 0, criticalCount, highCount, warningCount, issues, passed, warnings, failures, upstreamPlaybook, deepResults };
}

/** @param {string} [targetDir] @param {{ force?: boolean }} [options] */
export function initReadinessTemplate(targetDir = process.cwd(), options = {}) {
  const root = path.resolve(targetDir);
  const targets = detectMobileAppTargets(root);
  const destDir = targets.length > 0 ? targets[0].absPath : root;
  const outPath = path.join(destDir, '.app-review-readiness.json');
  if (fs.existsSync(outPath) && !options.force) return { created: false, path: outPath, reason: 'already_exists' };
  const checks = {
    demo_account_and_live_backend: { status: 'pending', notes: 'Active reviewer credentials without 2FA and live prod backend.' },
    privacy_nutrition_and_data_safety_parity: { status: 'pending', notes: 'Match Apple Nutrition Labels and Play Data Safety with runtime SDKs.' },
    in_app_account_deletion_verified: { status: 'pending', notes: 'Tested on device; deletes account and user data.' },
    review_notes_and_screenshots: { status: 'pending', notes: 'Current build screenshots showing real UI.' },
    iap_and_restore_purchases: { status: 'pending', notes: 'Reviewer can reach IAP and Restore Purchases.' },
    age_rating_and_regional_laws_2026: { status: 'pending', notes: 'Completed 2026 age-rating questionnaire and regional AI/age disclosures.' }
  };
  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ schemaVersion: 1, notes: 'Set status to "pass", "fail", or "n/a" after manual check.', checks }, null, 2) + '\n', 'utf-8');
  return { created: true, path: outPath };
}
/** @param {{ tool?: string, tool_name?: string, tool_input?: Record<string, any>, args?: Record<string, any>, cwd?: string }} [payload] @param {{ rootDir?: string, env?: Record<string, string | undefined> }} [options] */
export function evaluateAppStoreSubmitCommand(payload = {}, options = {}) {
  const toolName = String(payload.tool || payload.tool_name || '').toLowerCase();
  if (!SHELL_TOOLS.has(toolName)) return { allowed: true };
  const cmd = String(payload.args?.CommandLine || payload.args?.command || payload.args?.cmd || payload.tool_input?.command || '');
  if (!cmd.trim() || !cmd.split(/&&|\|\||;|\n/).some(s => { const t = s.trim(); return t && !PKG_INSTALL_SEG_REGEX.test(t) && SUBMIT_CMD_REGEX.test(t); })) return { allowed: true };
  const rootDir = options.rootDir || payload.cwd || process.cwd();
  if (!hasMobileAppSurface(rootDir)) return { allowed: true };
  if ((options.env || process.env).APP_STORE_GUARD_OK === '1') return { allowed: true, warning: `${storeLabel()}: Override APP_STORE_GUARD_OK=1 active for submit command.` };
  const report = auditAppStoreCompliance(rootDir);
  if (!report.ok) return { allowed: false, reason: `${storeLabel()}: Blocked submit command due to ${report.criticalCount} critical App Store/Play risk(s). Fix or set APP_STORE_GUARD_OK=1.`, findings: report.issues };
  return { allowed: true };
}
/** @param {string} [destDir] */
export function installUpstreamPlaybook(destDir) {
  const resolvedDest = path.resolve(destDir || path.join(os.homedir(), '.config', 'agent-governance', 'tools', 'app-store-compliance'));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-playbook-'));
  try {
    execFileSync('git', ['clone', '--depth', '1', '--', 'https://github.com/mjmirza/app-store-compliance.git', tmpDir], { stdio: 'ignore', timeout: 30000 });
    for (const s of ['app-store-compliance', 'app-store-audit']) {
      const sd = path.join(tmpDir, 'skills', s);
      if (fs.existsSync(sd) && verifySkillIntegrity(sd, { minScore: 85 }).score < 85) return { installed: false, path: resolvedDest, reason: `Skill '${s}' failed security scan.` };
    }
    const guard = path.join(tmpDir, 'agent-os', 'hooks', 'app-store-compliance-guard.sh');
    if (!fs.existsSync(guard) || spawnSync('bash', ['-n', guard], { encoding: 'utf-8' }).status !== 0) return { installed: false, path: resolvedDest, reason: 'Upstream guard script failed verification.' };
    if (fs.existsSync(resolvedDest)) fs.rmSync(resolvedDest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
    fs.cpSync(tmpDir, resolvedDest, { recursive: true, filter: s => path.basename(s) !== '.git' });
    return { installed: true, path: resolvedDest, version: readTextSafe(path.join(resolvedDest, 'VERSION')).trim() || 'unknown', license: 'LicenseRef-OpenRoots-ORA-2.3 (free <= USD 20M annual revenue)' };
  } finally { fs.rmSync(tmpDir, { recursive: true, force: true }); }
}
function runSelfTest() {
  console.log(`${simLabel()} ${storeLabel()}: Running App Store compliance guard self-test...`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stng-appstore-self-'));
  try {
    const mobileDir = path.join(tmp, 'apps', 'mobile');
    fs.mkdirSync(path.join(mobileDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(mobileDir, 'package.json'), JSON.stringify({ dependencies: { expo: '^52.0.0', 'expo-secure-store': '^14.0.0' } }));
    fs.writeFileSync(path.join(mobileDir, 'app.json'), JSON.stringify({ expo: { name: 'DemoApp', ios: { bundleIdentifier: 'com.acme.demo' }, android: { package: 'com.acme.demo' } } }));
    fs.writeFileSync(path.join(mobileDir, 'src', 'auth.ts'), 'export async function handleRegister() { return true; }\n');
    const blocked = evaluateAppStoreSubmitCommand({ tool: 'Bash', args: { command: 'eas submit --platform ios' } }, { rootDir: tmp, env: {} });
    const installedPkg = evaluateAppStoreSubmitCommand({ tool: 'bash', args: { command: 'pnpm install eas-cli' } }, { rootDir: tmp, env: {} });
    const webOnly = path.join(tmp, 'web-only');
    fs.mkdirSync(webOnly, { recursive: true });
    fs.writeFileSync(path.join(webOnly, 'package.json'), JSON.stringify({ dependencies: { astro: '^4.0.0' } }));
    const ok = blocked.allowed === false && installedPkg.allowed === true && auditAppStoreCompliance(webOnly).mobileSurfaceDetected === false;
    console.log(ok ? `${storeLabel()}: All App Store compliance checks PASSED.` : `${storeLabel()}: Self-test failed.`);
    process.exit(ok ? 0 : 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
async function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--test')) { runSelfTest(); return; }
  if (args.includes('--install-playbook')) {
    const cand = args[args.indexOf('--install-playbook') + 1];
    const res = installUpstreamPlaybook(cand && !cand.startsWith('-') ? cand : undefined);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.installed ? 0 : 1);
  }
  if (args.includes('--init-readiness')) { console.log(JSON.stringify(initReadinessTemplate(args.find(a => !a.startsWith('-')) || process.cwd(), { force: args.includes('--force') }), null, 2)); process.exit(0); }
  if (!args.includes('--audit') && !process.stdin.isTTY) {
    try {
      const raw = fs.readFileSync(0, 'utf-8').trim();
      const verdict = raw.startsWith('{') ? evaluateAppStoreSubmitCommand(JSON.parse(raw)) : { allowed: true };
      if (!verdict.allowed) { console.error(verdict.reason); process.exit(2); }
    } catch { /* fallback: invalid stdin JSON treated as non-blocking */ }
    process.exit(0);
  }
  const rep = auditAppStoreCompliance(args.find(a => !a.startsWith('-')) || process.cwd(), { deep: args.includes('--deep') });
  console.log(JSON.stringify(rep, null, 2));
  process.exit(!rep.ok && !args.includes('--no-exit') ? 1 : 0);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) runCli();
