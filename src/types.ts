export type LastModifiedBy = 'user' | 'claude-mcp';

export type ActionRef = string | string[];

export interface TransitionTarget {
  target?: string;
  guard?: string;
  actions?: ActionRef;
  description?: string;
}

export type TransitionItem = string | TransitionTarget;
export type TransitionDef = TransitionItem | TransitionItem[];

export interface NodePosition {
  x: number;
  y: number;
}

export type NodeQuestionStatus = 'pending' | 'answered';

export interface NodeAiQuestion {
  id: string;
  question: string;
  answer?: string;
  status: NodeQuestionStatus;
  createdAt: string;
  answeredAt?: string;
  answeredBy?: string;
}

export interface StateMeta {
  isAsync?: boolean;
  timeoutMs?: number;
  capacity?: number | string;
  aiPrompt?: string;
  aiQuestions?: NodeAiQuestion[];
  position?: NodePosition;
  tags?: string[];
  [key: string]: unknown;
}

export type StateNodeType = 'atomic' | 'final' | 'compound' | 'parallel';

export interface StateNodeConfig {
  id?: string;
  type?: StateNodeType;
  initial?: string;
  description?: string;
  meta?: StateMeta;
  states?: Record<string, StateNodeConfig>;
  on?: Record<string, TransitionDef>;
  after?: Record<string, TransitionDef>;
  onDone?: TransitionDef;
  entry?: ActionRef;
  exit?: ActionRef;
  tags?: string[];
}

export interface StateMachineConfig {
  id: string;
  type?: StateNodeType;
  initial: string;
  description?: string;
  context?: Record<string, unknown>;
  states: Record<string, StateNodeConfig>;
}

export interface IdeaDocument {
  id: string;
  title: string;
  rawIdea: string;
  updatedAt: string;
  lastModifiedBy: LastModifiedBy;
  machine: StateMachineConfig;
}

export type HealthSeverity = 'error' | 'warning' | 'info';
export type HealthStatus = 'healthy' | 'warning' | 'critical';

export interface HealthIssue {
  code: string;
  severity: HealthSeverity;
  message: string;
  suggestion: string;
  stateId?: string;
  relatedStates?: string[];
  event?: string;
}

export interface HealthMetrics {
  totalStates: number;
  reachableStates: number;
  unreachableStates: number;
  finalStates: number;
  asyncStates: number;
  totalTransitions: number;
  cycleCount: number;
}

export interface HealthReport {
  machineId: string;
  status: HealthStatus;
  score: number;
  analyzedAt: string;
  issues: HealthIssue[];
  nodeIssues: Record<string, HealthIssue[]>;
  metrics: HealthMetrics;
}

export interface IdeaHealthSummary {
  status: HealthStatus;
  score: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

export interface IdeaSummary {
  id: string;
  title: string;
  updatedAt: string;
  lastModifiedBy: LastModifiedBy;
  excerpt: string;
  stateCount: number;
  healthSummary: IdeaHealthSummary;
}

export interface IdeaWithHealth {
  idea: IdeaDocument;
  health: HealthReport;
}

export interface IdeaSnapshotMeta {
  snapshotId: string;
  ideaId: string;
  capturedAt: string;
  lastModifiedBy: LastModifiedBy;
  reason: string;
  stateCount: number;
  healthScore: number;
}

export interface IdeaSnapshot {
  meta: IdeaSnapshotMeta;
  document: IdeaDocument;
}

export interface WorkspaceInfo {
  ideasDir: string;
  mcpBinaryHint: string;
}

export interface IdeaFileEventPayload {
  eventType: 'changed' | 'deleted';
  ideaId: string;
  lastModifiedBy?: LastModifiedBy;
  updatedAt?: string;
  timestamp: string;
}

export type ThemeMode = 'dark' | 'light';

export function normalizeTransitionList(def: TransitionDef | undefined): TransitionTarget[] {
  if (!def) return [];
  const items = Array.isArray(def) ? def : [def];
  return items.map((item) => (typeof item === 'string' ? { target: item } : item));
}

export function normalizeActions(actions: ActionRef | undefined): string[] {
  if (!actions) return [];
  return Array.isArray(actions) ? actions : [actions];
}
