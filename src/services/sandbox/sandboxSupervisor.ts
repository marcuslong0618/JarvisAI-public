import {
  RECONNECT_BACKOFF_DELAYS_MS,
  RUNTIME_STABILITY_WINDOW_MS,
  type LkgSnapshot,
  type PluginCapability,
  type PluginCompatibilityReport,
} from './sandboxTypes';

export interface PluginCompatibilityInput {
  installed: boolean;
  pluginVersion?: string | null;
  aidlVersion?: number;
  capabilities?: readonly PluginCapability[];
  platform?: string;
}

export function evaluatePluginCompatibility(
  status: PluginCompatibilityInput,
): PluginCompatibilityReport {
  if (!status.installed) {
    return {
      installed: false,
      mode: 'not_installed',
      pluginVersion: null,
      aidlVersion: 0,
      capabilities: [],
      upgradeRecommended: false,
      notice:
        status.platform === 'ios'
          ? 'iOS 原生沙盒未就绪，请前往「iOS 原生沙盒」页面执行检测或初始化自检。'
          : '内置 Mini-Linux 运行时未就绪，请前往「Linux 沙盒」页面检测或初始化环境。',
    };
  }

  const aidlVersion =
    typeof status.aidlVersion === 'number' && status.aidlVersion > 0
      ? Math.floor(status.aidlVersion)
      : 1;
  const capabilities: readonly PluginCapability[] = Array.isArray(status.capabilities)
    ? [...status.capabilities]
    : [];
  const pluginVersion = status.pluginVersion ?? null;

  if (aidlVersion >= 2) {
    return {
      installed: true,
      mode: 'full_v0_2',
      pluginVersion,
      aidlVersion,
      capabilities,
      upgradeRecommended: false,
      notice: null,
    };
  }

  return {
    installed: true,
    mode: 'legacy_v0_1',
    pluginVersion,
    aidlVersion,
    capabilities,
    upgradeRecommended: true,
    notice:
      '检测到旧版 Mini-Linux 插件（v0.1.0 / AIDL v1），已自动启用兼容降级模式。建议升级至 v0.2.0 插件以解锁多工作区管理、实时流式终端、进程组取消与 LKG 健康保护。',
  };
}

export function createDefaultLkgSnapshot(
  stabilityWindowMs: number = RUNTIME_STABILITY_WINDOW_MS,
): LkgSnapshot {
  return {
    schemaVersion: 1,
    runtimeState: 'NORMAL',
    consecutiveCrashes: 0,
    currentBootStartedAt: null,
    stabilityWindowMs,
    isCurrentBootStable: true,
    lastKnownGood: null,
    lastFailureReason: null,
    lastFailureAt: null,
  };
}

function cloneSnapshot(snap: LkgSnapshot): LkgSnapshot {
  return {
    ...snap,
    lastKnownGood: snap.lastKnownGood
      ? {
          ...snap.lastKnownGood,
          tools: { ...snap.lastKnownGood.tools },
        }
      : null,
  };
}

export interface SandboxHealthMachineOptions {
  initialSnapshot?: LkgSnapshot;
  stabilityWindowMs?: number;
  now?: () => number;
  onPersist?: (snap: LkgSnapshot) => void;
}

export interface StabilityToolsInput {
  python3: string | null;
  node: string | null;
  git: string | null;
  pluginVersion?: string | null;
  abi?: string | null;
}

/**
 * Last-Known-Good (LKG) runtime health state machine.
 *
 * States:
 * - `NORMAL`: runtime has passed the stability window (default 2 min).
 * - `STARTING`: fresh boot awaiting stability verification.
 * - `PROBATION`: recovering from a crash or rootfs rebuild; requires a full stability window.
 * - `SAFE_MODE`: entered immediately after >= 2 consecutive crashes; blocks auto-execution.
 */
export class SandboxHealthMachine {
  private snapshot: LkgSnapshot;
  private readonly stabilityWindowMs: number;
  private readonly now: () => number;
  private readonly onPersist?: (snap: LkgSnapshot) => void;

  constructor(options: SandboxHealthMachineOptions = {}) {
    this.stabilityWindowMs =
      options.stabilityWindowMs ??
      options.initialSnapshot?.stabilityWindowMs ??
      RUNTIME_STABILITY_WINDOW_MS;
    this.now = options.now ?? (() => Date.now());
    this.onPersist = options.onPersist;
    this.snapshot = options.initialSnapshot
      ? {
          ...cloneSnapshot(options.initialSnapshot),
          stabilityWindowMs: this.stabilityWindowMs,
        }
      : createDefaultLkgSnapshot(this.stabilityWindowMs);
  }

  getSnapshot(): LkgSnapshot {
    return cloneSnapshot(this.snapshot);
  }

  onBootStart(): LkgSnapshot {
    const nextState =
      this.snapshot.runtimeState === 'SAFE_MODE'
        ? 'SAFE_MODE'
        : this.snapshot.runtimeState === 'PROBATION'
          ? 'PROBATION'
          : 'STARTING';
    this.snapshot = {
      ...this.snapshot,
      runtimeState: nextState,
      currentBootStartedAt: this.now(),
      isCurrentBootStable: false,
    };
    this.persist();
    return this.getSnapshot();
  }

  evaluateStability(tools?: StabilityToolsInput): LkgSnapshot {
    if (this.snapshot.runtimeState === 'SAFE_MODE') {
      return this.getSnapshot();
    }

    const currentTime = this.now();
    if (this.snapshot.currentBootStartedAt === null) {
      this.snapshot = {
        ...this.snapshot,
        currentBootStartedAt: currentTime,
        isCurrentBootStable: false,
      };
      this.persist();
      return this.getSnapshot();
    }

    const elapsed = currentTime - this.snapshot.currentBootStartedAt;
    if (elapsed < this.stabilityWindowMs) {
      return this.getSnapshot();
    }

    const prevLkg = this.snapshot.lastKnownGood;
    this.snapshot = {
      ...this.snapshot,
      runtimeState: 'NORMAL',
      consecutiveCrashes: 0,
      isCurrentBootStable: true,
      lastKnownGood: {
        pluginVersion: tools?.pluginVersion ?? prevLkg?.pluginVersion ?? null,
        abi: tools?.abi ?? prevLkg?.abi ?? null,
        verifiedAt: currentTime,
        tools: {
          python3: tools ? tools.python3 : (prevLkg?.tools.python3 ?? null),
          node: tools ? tools.node : (prevLkg?.tools.node ?? null),
          git: tools ? tools.git : (prevLkg?.tools.git ?? null),
        },
        bootStatus: 'healthy',
      },
    };
    this.persist();
    return this.getSnapshot();
  }

  recordCrash(reason: string): LkgSnapshot {
    const nextCrashes = this.snapshot.consecutiveCrashes + 1;
    const trimmedReason = reason.trim() || 'unknown_crash';
    const nextState = nextCrashes >= 2 ? 'SAFE_MODE' : 'PROBATION';
    this.snapshot = {
      ...this.snapshot,
      runtimeState: nextState,
      consecutiveCrashes: nextCrashes,
      isCurrentBootStable: false,
      lastFailureReason: trimmedReason,
      lastFailureAt: this.now(),
    };
    this.persist();
    return this.getSnapshot();
  }

  recoverRetry(): LkgSnapshot {
    this.snapshot = {
      ...this.snapshot,
      runtimeState: 'PROBATION',
      currentBootStartedAt: this.now(),
      isCurrentBootStable: false,
    };
    this.persist();
    return this.getSnapshot();
  }

  recoverRebuildComplete(): LkgSnapshot {
    this.snapshot = {
      ...this.snapshot,
      runtimeState: 'PROBATION',
      consecutiveCrashes: 0,
      currentBootStartedAt: this.now(),
      isCurrentBootStable: false,
    };
    this.persist();
    return this.getSnapshot();
  }

  canAutoExecute(): boolean {
    return this.snapshot.runtimeState !== 'SAFE_MODE';
  }

  private persist(): void {
    this.onPersist?.(this.getSnapshot());
  }
}

export interface ReconnectBackoffOptions {
  onReconnectAttempt: (attempt: number, delayMs: number) => Promise<boolean>;
  isHalted?: () => boolean;
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancel?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface ScheduleNextResult {
  scheduled: boolean;
  attempt: number;
  delayMs: number | null;
  exhausted: boolean;
}

/**
 * Bounded reconnect backoff controller (5s -> 15s -> 45s, max 3 attempts).
 * Never spins in an infinite battery-draining loop and immediately halts
 * when `isHalted()` returns true (e.g., runtime entered SAFE_MODE).
 */
export class ReconnectBackoffController {
  private readonly onReconnectAttempt: (attempt: number, delayMs: number) => Promise<boolean>;
  private readonly isHalted?: () => boolean;
  private readonly scheduleFn: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly cancelFn: (id: ReturnType<typeof setTimeout>) => void;

  private attemptCount = 0;
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(options: ReconnectBackoffOptions) {
    this.onReconnectAttempt = options.onReconnectAttempt;
    this.isHalted = options.isHalted;
    this.scheduleFn = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancelFn = options.cancel ?? ((id) => clearTimeout(id));
  }

  scheduleNext(): ScheduleNextResult {
    if (this.isHalted?.()) {
      this.clearPendingTimer();
      return {
        scheduled: false,
        attempt: this.attemptCount,
        delayMs: null,
        exhausted: false,
      };
    }

    if (this.attemptCount >= RECONNECT_BACKOFF_DELAYS_MS.length) {
      this.clearPendingTimer();
      return {
        scheduled: false,
        attempt: this.attemptCount,
        delayMs: null,
        exhausted: true,
      };
    }

    this.stopped = false;
    this.clearPendingTimer();

    const delayMs = RECONNECT_BACKOFF_DELAYS_MS[this.attemptCount]!;
    this.attemptCount += 1;
    const currentAttempt = this.attemptCount;

    this.timerId = this.scheduleFn(() => {
      this.timerId = null;
      if (this.stopped || this.isHalted?.()) {
        return;
      }
      void this.onReconnectAttempt(currentAttempt, delayMs)
        .then((reconnected) => {
          if (this.stopped) return;
          if (reconnected) {
            this.reset();
          } else if (!this.isHalted?.()) {
            this.scheduleNext();
          }
        })
        .catch(() => {
          if (this.stopped || this.isHalted?.()) return;
          this.scheduleNext();
        });
    }, delayMs);

    return {
      scheduled: true,
      attempt: currentAttempt,
      delayMs,
      exhausted: false,
    };
  }

  reset(): void {
    this.clearPendingTimer();
    this.attemptCount = 0;
    this.stopped = false;
  }

  stop(): void {
    this.stopped = true;
    this.clearPendingTimer();
  }

  getAttemptCount(): number {
    return this.attemptCount;
  }

  private clearPendingTimer(): void {
    if (this.timerId !== null) {
      this.cancelFn(this.timerId);
      this.timerId = null;
    }
  }
}
