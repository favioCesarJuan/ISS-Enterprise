/**
 * Type declarations for ISS-Enterprise (Intelligent Stack Scaffolding for Enterprise).
 * Zero-build runtime: implementation lives in ES modules with strict JSDoc + checkJs.
 */

export type ThemeMode = 'standard' | 'naval' | 'local';
export type RigidityLevel = 'standard' | 'strict' | 'fast-track';

export interface ThemeOptions {
  theme?: ThemeMode | string;
  themeFile?: string;
  rootDir?: string;
  args?: string[];
}

export interface RoleDefinition {
  key: string;
  standardRole: string;
  navalAlias: string;
  deck: string;
  responsibility: string;
}

export interface ThemePalette {
  name: string;
  zones: Record<string, string>;
  labels: Record<string, string>;
  defaults: {
    from: string;
    to: string;
  };
  clockPrefix: string | null;
}

export interface ThemeDescriptor extends ThemePalette {
  roles: Record<string, string>;
  mode: ThemeMode;
  source: string;
}

export interface TechStackFlags {
  hasPackageJson: boolean;
  hasTurbo: boolean;
  hasPnpmWorkspace: boolean;
  hasNext: boolean;
  hasNest: boolean;
  hasExpo: boolean;
  hasAstro: boolean;
  hasVite: boolean;
  hasFlutter: boolean;
  hasCapacitor: boolean;
  hasMobileApp: boolean;
  hasTauri: boolean;
  hasPython: boolean;
  hasFastApi: boolean;
  hasDjango: boolean;
  hasFlask: boolean;
  hasGo: boolean;
  hasRust: boolean;
  hasDocker: boolean;
  hasPlaywright: boolean;
  hasMaestro: boolean;
  hasDrizzle: boolean;
  hasBiome: boolean;
}

export type TechConfidenceStatus = 'detected' | 'confirmed' | 'inferred' | 'active' | 'deprecated';

export interface TechInventoryEntry {
  id: string;
  status: TechConfidenceStatus;
  confidence: number;
  sources: string[];
  scopes: string[];
}

export interface WorkspaceUnit {
  relPath: string;
  name: string;
  techIds: string[];
  stylingStrategy: string;
  isMobile: boolean;
  isUi: boolean;
}

export interface ProjectProfile {
  archetype: string;
  exists?: boolean;
  path: string;
  files?: string[];
  summary: string;
  techStack?: Partial<TechStackFlags>;
  stylingStrategy?: string;
  detectedFrameworks?: string[];
  mobileTargets?: string[];
  techInventory?: TechInventoryEntry[];
  workspaces?: WorkspaceUnit[];
  confidenceSummary?: Record<TechConfidenceStatus, number>;
}

export interface VerificationCommands {
  language: string;
  testCommand: string;
  lintCommand: string;
  buildCommand: string;
}

export interface CustomInvestigationConfig {
  runtime?: string;
  packageManager?: string;
  linter?: string;
  typecheck?: string;
  recommendedArch?: string;
  fileLayout?: string;
  framework?: string;
  pattern?: string;
  language?: string;
  testRunner?: string;
  frontend?: string;
  reactiveModel?: string;
  styling?: string;
  customName?: string;
  rules?: string[];
}

export interface CustomInvestigation {
  query: string;
  recognized: boolean;
  category: string;
  matchedTech?: string;
  recommendation: string;
  config: CustomInvestigationConfig;
}

export interface TextQuestion {
  id: string;
  type: 'text';
  title: string;
  defaultValue: string;
}

export interface ChoiceQuestion {
  id: string;
  type?: 'choice';
  title: string;
  options: string[];
}

export type AdvisorQuestion = TextQuestion | ChoiceQuestion;

export type AdvisorAnswers = Record<string, unknown> &
  Partial<ProjectProfile> & {
    project_lifecycle?: string;
    project_summary?: string;
    project_domain?: string;
    domain_invariants?: string;
    project_non_goals?: string;
    project_purpose?: string;
    purpose?: string;
    architecture_pattern?: string;
    architecturePattern?: string;
    file_distribution?: string;
    fileDistribution?: string;
    styling_strategy?: string;
    coding_styles?: string;
    shield_rigidity?: string;
    crew_flavor?: string;
    domain?: string;
    invariants?: string;
    nonGoals?: string;
    projectName?: string;
    lifecycle?: string;
    interviewCompleted?: boolean;
  };

export interface ProjectContext {
  projectName: string;
  archetype: string;
  lifecycle: string;
  styling: string;
  distribution: string;
  allowTailwind: boolean;
  theme: ThemeMode;
  rigidity: RigidityLevel;
  commands: VerificationCommands;
  isMonorepo: boolean;
  isHeadless: boolean;
  hasMobileApp: boolean;
  interviewCompleted: boolean;
  domain: string;
  summary: string;
  invariants: string;
  nonGoals: string;
  architecturePattern: string;
  codingStyles: string;
  customInvestigations: Record<string, CustomInvestigation>;
}

export interface ModelMetadata {
  provider: string;
  context: number;
  tier: string;
  speed: string;
}

export interface FleetModelAssignment {
  nature: string;
  navalAlias: string;
  deck: string;
  model: string;
  fallbackModel?: string;
  paraphraseModel?: string;
  crossModel?: boolean;
  authorProvider?: string;
  reviewerProvider?: string;
  isolationMode?: string;
  role?: string;
  purpose?: string;
  contextBudget?: {
    maxTokens: number;
    isConstrained: boolean;
    systemPromptBudget: number;
    chunkLimitLines: number;
    quarantineInSubagent: boolean;
  };
}

export type ProviderAvailabilityStatus = 'CONFIGURED' | 'DETECTED_LOCAL' | 'UNCONFIGURED';
export type ModelValidationStatus = 'UNVERIFIED' | 'VALIDATED' | 'FAILED';

export interface ProviderStateEntry {
  status: ProviderAvailabilityStatus;
  envKey: string;
  validationStatus: ModelValidationStatus;
  availableModels: string[];
}

export interface FleetProfile {
  detectedProviders: string[];
  hasLocalRunner: boolean;
  configuredProviders?: string[];
  recommendedProviders?: string[];
  fallbackUsed?: boolean;
  providerStates?: Record<string, ProviderStateEntry>;
  registryVersion?: string;
  registrySource?: string;
}

export interface FleetConfig {
  dominantProvider: string;
  availableModels: string[];
  models?: string[];
  officerRoster: Record<string, FleetModelAssignment>;
  budgetingDirectives: {
    enforceSmallContextQuarantine: boolean;
    maxSnippetLinesForSmallContext: number;
    cognitiveLanguageProtocol: {
      enabled: boolean;
      reasoningCore: string;
      ioLanguage: string;
      zeroTheatricalFiller: boolean;
    };
    coldReviewPolicy: {
      isolationMode: string;
      crossModelActive: boolean;
      authorProvider: string;
      reviewerProvider: string;
      paraphraseModel: string;
      criticModel: string;
      vitalLogicOnly: boolean;
    };
  };
}

export interface McpServerDefinition {
  command?: string;
  args?: string[];
  priority?: string;
  env?: Record<string, string>;
  type?: string;
  tool?: string;
  description: string;
}

export interface McpCatalogEntry {
  id: string;
  name: string;
  defaultServer: string;
  alternatives: string[];
  description: string;
  envVarsNeeded: string[];
}

export interface McpPlan {
  triad: Record<string, McpCatalogEntry>;
  recommendedConfig: {
    mcpServers: Record<string, McpServerDefinition>;
  };
  envVarsToCheck: string[];
}

export interface SkillFrontmatter {
  name: string;
  content: string;
}

export type SkillRecommendation = string;

export interface CompactedSkillPillar {
  canonicalName: string;
  domain: string;
  sourceSkills: string[];
  fusedContent: string;
  originalCount: number;
}

export interface SpecFrontmatterMeta {
  id: string | null;
  title: string | null;
  status: string | null;
  track: string | null;
  author: string | null;
  reviewer: string | null;
  updated: string | null;
  target_files: string[];
  test_files?: string[];
  verification_commands?: string[];
}

export interface SpecRequirementItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface SpecFileReport {
  filePath: string;
  relPath: string;
  hasFrontmatter: boolean;
  meta: SpecFrontmatterMeta;
  referencedFiles: string[];
  missingSections: string[];
  mtimeMs: number;
  requirements?: SpecRequirementItem[];
  testLinkage?: {
    declared: number;
    existing: number;
    missing: string[];
    unlinkedTargets: string[];
  };
}

export interface SpecAuditOptions {
  staleThresholdMs?: number;
  staleDraftMs?: number;
  runTests?: boolean;
}

export interface SpecDriftReport {
  ok: boolean;
  specsFound: number;
  specs: SpecFileReport[];
  passed: string[];
  warnings: string[];
  failures: string[];
  notVerified?: string[];
  testExecutions?: Array<{ spec: string; command: string; passed: boolean; exitCode: number }>;
}

export interface CreateSpecOptions {
  dryRun?: boolean;
  force?: boolean;
  title?: string;
  track?: string;
  targetFiles?: string[];
}

export interface CreateSpecResult {
  slug: string;
  relPath: string;
  fullPath: string;
  dryRun: boolean;
  content: string;
}

export type CheckStatus = 'PASS' | 'WARNING' | 'FAIL' | 'NOT_VERIFIED';
export type CheckMaturity = 'ABSENT' | 'PRESENT' | 'VALID' | 'EFFECTIVE';

export interface AuditCheckItem {
  id: string;
  area: string;
  status: CheckStatus;
  maturity?: CheckMaturity;
  message: string;
  remediation?: string;
}

export interface AuditAreaSummary {
  area: string;
  label: string;
  status: CheckStatus;
  passed: number;
  warnings: number;
  failures: number;
  notVerified: number;
}

export type AuditOptions = SpecAuditOptions & {
  strictAppStore?: boolean;
  verifyHooks?: boolean;
  fast?: boolean;
  strictUnverified?: boolean;
  runSpecTests?: boolean;
};

export interface AuditReport {
  targetDir: string;
  passed: string[];
  warnings: string[];
  failures: string[];
  notVerified?: string[];
  checks?: AuditCheckItem[];
  areas?: AuditAreaSummary[];
  score?: number;
  scoreBreakdown?: {
    maxPoints: number;
    earnedPoints: number;
  };
  mode?: 'standard' | 'fast';
  ok: boolean;
}

export interface MobileAppTarget {
  relPath: string;
  absPath: string;
  framework: string;
  platforms: Array<'ios' | 'android'>;
  hasNativeIos: boolean;
  hasNativeAndroid: boolean;
  hasExpoConfig: boolean;
}

export interface AppStoreFinding {
  ruleId: string;
  platform: string;
  guideline: string;
  severity: string;
  target: string;
  file: string;
  message: string;
  fix: string;
}

export interface UpstreamPlaybookInfo {
  installed: boolean;
  rootDir: string | null;
  guardPath: string | null;
  version: string | null;
  license: string;
}

export interface AppStoreAuditReport {
  targetDir: string;
  mobileSurfaceDetected: boolean;
  targets: MobileAppTarget[];
  desktopMacosTargets: string[];
  ok: boolean;
  criticalCount: number;
  highCount: number;
  warningCount: number;
  issues: AppStoreFinding[];
  passed: string[];
  warnings: string[];
  failures: string[];
  upstreamPlaybook: UpstreamPlaybookInfo;
  deepResults: Array<{ target: string; status: number; critical: number; high: number; medium: number; verdictLine: string }>;
}

export interface ManagedFileEntry {
  sha256: string;
  ownership: 'managed' | 'merge' | 'preserve-user';
  updatedAt: string;
}

export interface SkillProvenanceEntry {
  origin: 'bundled' | 'custom' | 'external';
  sha256: string;
  trustLevel: 'trusted' | 'quarantined' | 'unverified';
  auditedAt: string;
}

export interface StngRuntimeContract {
  engine: string;
  protocolVersion: string;
  minCompatibleVersion: string;
  deployedVersion: string;
  hookChecksums: Record<string, string>;
}

export interface GovernanceManifest {
  schemaVersion: string;
  generatedAt: string;
  contract: {
    name: string;
    version: string;
    issVersion: string;
    stngRuntime: StngRuntimeContract;
  };
  project: {
    name: string;
    archetype: string;
    lifecycle: string;
    domain: string;
    summary: string;
    invariants: string;
    nonGoals: string;
    architecturePattern: string;
    fileDistribution: string;
    interviewCompleted: boolean;
  };
  stack: {
    stylingStrategy: string;
    allowTailwind: boolean;
    isMonorepo: boolean;
    isHeadless: boolean;
    hasMobileApp: boolean;
    hasUiSurface: boolean;
    codingStyles: string;
    inventory: TechInventoryEntry[];
  };
  verification: VerificationCommands;
  governance: {
    theme: ThemeMode;
    rigidity: RigidityLevel;
    autoUpdate: boolean;
    rulePacks?: string[];
    disabledRules?: string[];
    security: {
      shellGuard: RigidityLevel;
      skillScanning: string;
      secretScanning: string;
      semgrep: string;
    };
  };
  agents: {
    dominantProvider: string;
    fallbackUsed: boolean;
    coldReview: {
      enabled: boolean;
      crossModelPreferred: boolean;
      crossModelActive: boolean;
      zeroContext: boolean;
      readOnly: boolean;
      authorProvider: string;
      reviewerProvider: string;
      criticModel: string;
      paraphraseModel: string;
    };
  };
  managedFiles: Record<string, ManagedFileEntry>;
  skillsRegistry: Record<string, SkillProvenanceEntry>;
}

export interface ContractCompatibilityResult {
  compatible: boolean;
  reason?: string;
  warnings: string[];
  driftedHooks: string[];
}

export interface ColdReviewPacket {
  isolationMode: 'ZERO_CONTEXT_READ_ONLY';
  specPath: string;
  specContent: string;
  meta: SpecFrontmatterMeta;
  targetDiffs: Record<string, string>;
  testFiles: Record<string, string>;
  driftReport: SpecDriftReport;
  promptContract: {
    readOnly: boolean;
    zeroContext: boolean;
    requiredVerdictFormat: string;
  };
}

export interface ColdReviewGate {
  gate: string;
  passed: boolean;
  details: string;
}

export interface ColdReviewOptions {
  liveLlm?: boolean;
}

export interface ColdReviewResult {
  slug: string;
  specPath: string;
  verdict: 'PASS' | 'ABORT';
  gates: ColdReviewGate[];
  llmVerdict?: string;
  packet: ColdReviewPacket;
}

export interface LegalRule {
  id: string;
  name: string;
  category: string;
  message: string;
  severity: string;
}

export interface LegalViolation {
  ruleId: string;
  ruleName: string;
  category: string;
  message: string;
  severity: string;
  file: string;
}

export interface LegalAuditReport {
  targetDir: string;
  appSurfaceDetected: boolean;
  filesScanned: number;
  ok: boolean;
  issues: LegalViolation[];
  passed: string[];
  warnings: string[];
  failures: string[];
}

export interface AutoUpdateOptions {
  checkOnly?: boolean;
  force?: boolean;
  source?: string | null;
  cooldownMs?: number;
  quiet?: boolean;
  framework?: string;
}

export interface AutoUpdateResult {
  status: string;
  framework: string;
  currentVersion: string;
  upstreamVersion: string | null;
  source: string | null;
  updated: boolean;
  backupDir?: string;
  reason?: string;
  error?: string;
  missingHooks?: string[];
}

export interface GenerateOptions {
  dryRun?: boolean;
  force?: boolean;
  theme?: ThemeMode | string;
  rigidity?: RigidityLevel | string;
  interviewCompleted?: boolean;
  createInitialSpec?: boolean;
}

export interface ScaffoldOptions {
  project_purpose?: string;
  purpose?: string;
  archetype?: string;
  file_distribution?: string;
  distribution?: string;
  projectName?: string;
  useOfficialCli?: boolean;
}

export interface UpdaterOptions {
  source?: string | null;
  checkOnly?: boolean;
  yes?: boolean;
}

export interface UpdaterResult {
  updateAvailable?: boolean;
  currentVersion?: string;
  upstreamVersion?: string;
  aborted?: boolean;
  reason?: string;
  success?: boolean;
  version?: string;
  backupDir?: string;
  rollback?: boolean;
  error?: string;
}

export interface LifecycleGaps {
  hasTests: boolean;
  hasLinter: boolean;
  hasMcp: boolean;
  hasCrew: boolean;
  hasSemgrep: boolean;
  hasGitHooks: boolean;
}

export interface LifecycleDetection {
  inferredStage: string;
  commitCount: number;
  hasPkg: boolean;
  hasGit: boolean;
  gaps: LifecycleGaps;
}

export interface LifecycleRecommendation {
  category: string;
  title: string;
  details: string;
}

export interface LifecycleProfile {
  evaluatedAt: string;
  lifecycleStage: string;
  targetDir: string;
  metrics: {
    commitCount: number;
    gaps: LifecycleGaps;
  };
  recommendations: LifecycleRecommendation[];
}

export function runCLI(args?: string[]): Promise<void>;
export function detectProject(targetDir?: string): ProjectProfile;
export function resolveTheme(args?: string[], options?: ThemeOptions): ThemeMode;
export function allocateFleet(
  availableModels?: string[],
  dominantProvider?: string,
  options?: { detectedProviders?: string[] }
): FleetConfig;
export function allocateCrewToFleet(providers?: string[]): FleetConfig;
export function buildMcpPlan(
  techStack?: Partial<TechStackFlags>,
  dominantProvider?: string
): McpPlan;
export function generateGovernanceArchitecture(
  targetDir: string,
  profile?: Partial<AdvisorAnswers> | ProjectProfile,
  fleetPlan?: Partial<FleetConfig>,
  mcpPlan?: Partial<McpPlan>,
  options?: GenerateOptions
): string[];
export function runGovernanceAudit(targetDir?: string, options?: AuditOptions): AuditReport;
export function auditSpecDrift(rootDir?: string, options?: SpecAuditOptions): SpecDriftReport;
export function createSpecTemplate(
  targetDir?: string,
  slug?: string,
  options?: CreateSpecOptions
): CreateSpecResult;
export function buildColdReviewPacket(rootDir?: string, slug?: string): ColdReviewPacket;
export function runColdReview(
  rootDir?: string,
  slug?: string,
  options?: ColdReviewOptions
): Promise<ColdReviewResult>;
