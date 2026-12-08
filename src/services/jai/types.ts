import type {
  AdapterToolCall,
  ChatMessageRole,
  UsageStats,
} from '@/services/providers/openAICompatibleAdapter';
import type { VizSpec } from '@/components/viz/vizSchema';

/**
 * JAI-01：Jarvis Agent Intelligence 核心类型与冻结契约。
 */

export const MAX_STEPS = 5;
export const MAX_RETRIES_PER_STEP = 2;
export const JAI_SETTINGS_KEY = 'ai.jai';

export type IntentCategory = 'direct_chat' | 'memory_qa' | 'plan_and_act';

export type WebSearchMode = 'auto' | 'on' | 'off';

export type RiskLevel = 'L0' | 'L1' | 'L2' | 'L3';

export interface JaiSettings {
  enabled: boolean;
  /** 可选轻量模型引用（ModelConfig.id 或 apiModelId）；null 表示复用当前主力模型。 */
  fastModelRef: string | null;
}

export const DEFAULT_JAI_SETTINGS: JaiSettings = {
  enabled: true,
  fastModelRef: null,
};

export function normalizeJaiSettings(raw: unknown): JaiSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_JAI_SETTINGS };
  }
  const obj = raw as { enabled?: unknown; fastModelRef?: unknown };
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_JAI_SETTINGS.enabled;
  const fastModelRef =
    typeof obj.fastModelRef === 'string' && obj.fastModelRef.trim().length > 0
      ? obj.fastModelRef.trim()
      : null;
  return { enabled, fastModelRef };
}

export type JaiStepStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'approved'
  | 'rejected'
  | 'succeeded'
  | 'failed'
  | 'skipped'
  | 'aborted';

export interface JaiPlanStep {
  id: string;
  title: string;
  toolName: string | null;
  args: Record<string, unknown>;
  /** 风险等级必须由 toolRegistry.ts 硬编码绑定，绝不由大模型输出决定。 */
  riskLevel: RiskLevel;
  status: JaiStepStatus;
  retries: number;
  startedAt?: number;
  durationMs?: number | null;
  summary?: string;
  error?: string | null;
  outputPreview?: string;
  sources?: readonly { title: string; url: string }[];
  autoWebSearch?: boolean;
}

export interface JaiApprovalRequest {
  requestId: string;
  stepId: string;
  toolName: string;
  toolLabel: string;
  riskLevel: 'L2' | 'L3';
  argsSummary: string;
  reason: string;
  createdAt: number;
}

export type JaiApprovalDecision = 'approve' | 'reject';

export interface JaiVisualTrendPoint {
  date: string;
  label: string;
  costLabel: string;
  tokens: number;
  value: number;
}

export interface JaiCostBreakdownVisualData {
  type: 'cost_breakdown';
  title: string;
  mobile: {
    requests: number;
    costCny: string;
    costCnyNumber: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    budgetRatio: number | null;
    budgetUsedLabel?: string;
    budgetTotalLabel?: string;
  };
  desktop: {
    connected: boolean;
    todayUsd: number;
    monthUsd: number;
    inputTokens: number;
    outputTokens: number;
    cacheTokens: number;
    totalTokens: number;
  };
  dailyTrend: JaiVisualTrendPoint[];
}

export type JaiVisualData = JaiCostBreakdownVisualData;

export interface JaiMediaFileItem {
  fileId: string;
  name: string;
  kind: 'video' | 'audio' | 'image' | 'doc';
  mimeType: string;
  sizeBytes: number;
  rootLabel: string;
  deviceName?: string;
  canDirectPlay: boolean;
  needsTranscode: boolean;
  readable?: boolean;
  streamUrl: string | null;
  hlsUrl: string | null;
  previewUrl: string | null;
  expiresAt?: string | null;
}

export interface JaiExecutionTrace {
  intent: IntentCategory;
  intentSource: 'rule' | 'fast_model' | 'fallback';
  modelTierUsed: {
    fastModel: string | null;
    primaryModel: string;
  };
  steps: JaiPlanStep[];
  pendingApproval: JaiApprovalRequest | null;
  summary: string;
  totalDurationMs: number;
  degradedToDirectChat?: boolean;
  aborted?: boolean;
  visualData?: JaiVisualData | null;
  vizSpecs?: VizSpec[];
  mediaFiles?: JaiMediaFileItem[];
}

export interface JaiTextMessage {
  role: ChatMessageRole;
  content: string;
  tool_calls?: readonly AdapterToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface JaiCompletionRequest {
  tier: 'fast' | 'primary';
  messages: readonly JaiTextMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  signal: AbortSignal;
  onDelta?: (chunk: string) => void;
}

export interface JaiCompletionResult {
  content: string;
  usage: UsageStats | null;
  usageSource: 'provider' | 'estimated';
  costMicroCny: number;
  latencyMs: number;
  providerRequestId: string | null;
  finishReason: string | null;
}

export type JaiCompletionFn = (req: JaiCompletionRequest) => Promise<JaiCompletionResult>;
