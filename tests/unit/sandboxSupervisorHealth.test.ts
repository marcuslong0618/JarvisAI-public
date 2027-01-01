import {
  evaluatePluginCompatibility,
  ReconnectBackoffController,
  SandboxHealthMachine,
} from '@/services/sandbox/sandboxSupervisor';
import {
  RECONNECT_BACKOFF_DELAYS_MS,
  RUNTIME_STABILITY_WINDOW_MS,
  type LkgSnapshot,
} from '@/services/sandbox/sandboxTypes';

describe('SandboxSupervisor: LKG 2-min stability, 2-strike Safe Mode, 5s/15s/45s backoff, and v0.1.0 fallback', () => {
  it('enforces 2-minute health timer before promoting to NORMAL and writing LKG snapshot', () => {
    let now = 1_000_000;
    const persisted: LkgSnapshot[] = [];
    const machine = new SandboxHealthMachine({
      now: () => now,
      onPersist: (snap) => persisted.push(snap),
    });

    machine.onBootStart();
    expect(machine.getSnapshot().runtimeState).toBe('STARTING');
    expect(machine.getSnapshot().isCurrentBootStable).toBe(false);

    // 1ms before 2-minute window: NOT stable yet
    now += RUNTIME_STABILITY_WINDOW_MS - 1;
    machine.evaluateStability({
      python3: 'Python 3.12.9',
      node: 'v22.14.0',
      git: 'git version 2.47.2',
      pluginVersion: '0.2.0',
      abi: 'arm64-v8a',
    });
    expect(machine.getSnapshot().isCurrentBootStable).toBe(false);
    expect(machine.getSnapshot().lastKnownGood).toBeNull();

    // At exactly 2 minutes (120,000ms): promoted to NORMAL + LKG recorded
    now += 1;
    machine.evaluateStability({
      python3: 'Python 3.12.9',
      node: 'v22.14.0',
      git: 'git version 2.47.2',
      pluginVersion: '0.2.0',
      abi: 'arm64-v8a',
    });
    const snap = machine.getSnapshot();
    expect(snap.runtimeState).toBe('NORMAL');
    expect(snap.isCurrentBootStable).toBe(true);
    expect(snap.consecutiveCrashes).toBe(0);
    expect(snap.lastKnownGood).toMatchObject({
      pluginVersion: '0.2.0',
      abi: 'arm64-v8a',
      bootStatus: 'healthy',
      tools: {
        python3: 'Python 3.12.9',
        node: 'v22.14.0',
        git: 'git version 2.47.2',
      },
    });
    expect(persisted.length).toBeGreaterThan(0);
  });

  it('enters SAFE_MODE after 2 consecutive crashes and supports PROBATION retry & rebuild recovery', () => {
    let now = 5_000_000;
    const machine = new SandboxHealthMachine({ now: () => now });

    machine.onBootStart();
    machine.recordCrash('proot segfault 1');
    expect(machine.getSnapshot().consecutiveCrashes).toBe(1);
    expect(machine.getSnapshot().runtimeState).not.toBe('SAFE_MODE');
    expect(machine.canAutoExecute()).toBe(true);

    // Second consecutive crash -> SAFE_MODE
    now += 10_000;
    machine.recordCrash('proot segfault 2');
    expect(machine.getSnapshot().consecutiveCrashes).toBe(2);
    expect(machine.getSnapshot().runtimeState).toBe('SAFE_MODE');
    expect(machine.canAutoExecute()).toBe(false);

    // Retry enters PROBATION
    now += 5_000;
    machine.recoverRetry();
    expect(machine.getSnapshot().runtimeState).toBe('PROBATION');
    expect(machine.getSnapshot().isCurrentBootStable).toBe(false);

    // Crash during PROBATION before 2 minutes -> immediately back to SAFE_MODE
    now += 30_000;
    machine.recordCrash('probation crash');
    expect(machine.getSnapshot().runtimeState).toBe('SAFE_MODE');

    // Rebuild rootfs -> enters PROBATION and stabilizes after 2 minutes
    now += 5_000;
    machine.recoverRebuildComplete();
    expect(machine.getSnapshot().runtimeState).toBe('PROBATION');
    now += RUNTIME_STABILITY_WINDOW_MS;
    machine.evaluateStability({
      python3: 'Python 3.12.9',
      node: 'v22.14.0',
      git: 'git version 2.47.2',
      pluginVersion: '0.2.0',
      abi: 'arm64-v8a',
    });
    expect(machine.getSnapshot().runtimeState).toBe('NORMAL');
    expect(machine.getSnapshot().consecutiveCrashes).toBe(0);
  });

  it('schedules reconnect backoff strictly at 5s -> 15s -> 45s and halts to prevent battery drain', async () => {
    expect(RECONNECT_BACKOFF_DELAYS_MS).toEqual([5_000, 15_000, 45_000]);
    const scheduledDelays: number[] = [];
    const callbacks: Array<() => void> = [];
    let attemptCount = 0;

    const controller = new ReconnectBackoffController({
      onReconnectAttempt: async () => {
        attemptCount += 1;
        return false; // simulate failed reconnect
      },
      schedule: (fn, ms) => {
        scheduledDelays.push(ms);
        callbacks.push(fn);
        return scheduledDelays.length as unknown as ReturnType<typeof setTimeout>;
      },
      cancel: () => undefined,
    });

    const r1 = controller.scheduleNext();
    expect(r1).toEqual({ scheduled: true, attempt: 1, delayMs: 5_000, exhausted: false });
    callbacks.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    // Failed attempt 1 automatically chains attempt 2 (15s)
    expect(scheduledDelays).toEqual([5_000, 15_000]);
    callbacks.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    // Failed attempt 2 automatically chains attempt 3 (45s)
    expect(scheduledDelays).toEqual([5_000, 15_000, 45_000]);
    callbacks.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    // After 3 failed attempts, no 4th timer is scheduled (exhausted -> no infinite loop)
    expect(callbacks).toHaveLength(0);
    const r4 = controller.scheduleNext();
    expect(r4).toEqual({ scheduled: false, attempt: 3, delayMs: null, exhausted: true });
    expect(scheduledDelays).toEqual([5_000, 15_000, 45_000]);
    expect(attemptCount).toBe(3);
  });

  it('detects legacy v0.1.0 plugin vs full v0.2.0 plugin without crashing', () => {
    const missing = evaluatePluginCompatibility({ installed: false });
    expect(missing.mode).toBe('not_installed');

    const legacy = evaluatePluginCompatibility({
      installed: true,
      pluginVersion: '0.1.0',
      aidlVersion: 1,
      capabilities: [],
    });
    expect(legacy.mode).toBe('legacy_v0_1');
    expect(legacy.upgradeRecommended).toBe(true);
    expect(legacy.notice).toContain('v0.2.0');

    const v2 = evaluatePluginCompatibility({
      installed: true,
      pluginVersion: '0.2.0',
      aidlVersion: 2,
      capabilities: ['workspaces', 'file_ops', 'streaming_v2', 'process_group_cancel', 'health_lkg', 'git_env'],
    });
    expect(v2.mode).toBe('full_v0_2');
    expect(v2.upgradeRecommended).toBe(false);
    expect(v2.capabilities).toContain('streaming_v2');

    const iosMissing = evaluatePluginCompatibility({ installed: false, platform: 'ios' });
    expect(iosMissing.mode).toBe('not_installed');
    expect(iosMissing.notice).toContain('iOS 原生沙盒');

    const iosPhase1 = evaluatePluginCompatibility({
      installed: true,
      pluginVersion: '3.2.0-ios-phase1',
      aidlVersion: 2,
      capabilities: [
        'workspaces',
        'file_ops',
        'streaming_v2',
        'process_group_cancel',
        'health_lkg',
        'builtin',
        'ios_jsc',
      ],
      platform: 'ios',
    });
    expect(iosPhase1.mode).toBe('full_v0_2');
    expect(iosPhase1.upgradeRecommended).toBe(false);
    expect(iosPhase1.capabilities).toContain('ios_jsc');
    expect(iosPhase1.capabilities).toContain('builtin');
  });
});
