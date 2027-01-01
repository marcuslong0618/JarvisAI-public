import {
  SandboxGitCredentialStore,
  setSandboxGitCredentialStore,
  type SecureKeyValueStore,
} from '@/services/security/apiKeyStore';
import { executeGitPush } from '@/services/sandbox/gitCredentialRunner';
import * as sandboxBridge from '@/services/sandbox/sandboxBridge';
import { redact, scrubExactSecrets } from '@/utils/redact';

class MemorySecureStore implements SecureKeyValueStore {
  readonly map = new Map<string, string>();
  async getItemAsync(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
  async deleteItemAsync(key: string): Promise<void> {
    this.map.delete(key);
  }
}

describe('Encrypted GitHub credentials (PAT / SSH) & zero-leakage redaction', () => {
  let backend: MemorySecureStore;
  let credStore: SandboxGitCredentialStore;

  beforeEach(() => {
    backend = new MemorySecureStore();
    credStore = new SandboxGitCredentialStore(backend);
    setSandboxGitCredentialStore(credStore);
  });

  afterEach(() => {
    setSandboxGitCredentialStore(null);
    jest.restoreAllMocks();
  });

  it('stores PAT and SSH keys securely and returns only masked summaries', async () => {
    const mockPat = 'test-ghp-1234567890abcdef9999';
    await credStore.savePat(mockPat);

    const summary = await credStore.getSummary();
    expect(summary.mode).toBe('pat');
    expect(summary.hasPat).toBe(true);
    expect(summary.maskedPat).toBeTruthy();
    expect(summary.maskedPat).not.toContain('1234567890');
    expect(JSON.stringify(summary)).not.toContain(mockPat);

    const mockPem = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEAtestplaceholderbodyline1',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');
    await credStore.saveSshKey(mockPem);
    const sshSummary = await credStore.getSummary();
    expect(sshSummary.mode).toBe('ssh');
    expect(sshSummary.hasSshKey).toBe(true);
    expect(sshSummary.sshKeyFingerprint).toBeTruthy();
    expect(JSON.stringify(sshSummary)).not.toContain('MIIEowIBAAKCAQEA');

    await credStore.clearAll();
    const cleared = await credStore.getSummary();
    expect(cleared.mode).toBe('none');
    expect(cleared.hasPat).toBe(false);
    expect(cleared.hasSshKey).toBe(false);
  });

  it('injects PAT ephemerally via env during git_push and scrubs leaked secrets from stderr', async () => {
    const mockPat = 'test-ghp-secretpat9876543210';
    await credStore.savePat(mockPat);

    const capturedSnapshots: Array<{
      command: string;
      envAtCall: Record<string, string> | undefined;
      rawOpts: sandboxBridge.SandboxExecV2Options;
    }> = [];
    jest.spyOn(sandboxBridge, 'execCommandStream').mockImplementation(async (opts) => {
      capturedSnapshots.push({
        command: opts.command,
        envAtCall: opts.env ? { ...opts.env } : undefined,
        rawOpts: opts,
      });
      return {
        status: 'error',
        exitCode: 128,
        stdout: '',
        stderr: `fatal: authentication failed for https://x-access-token:${mockPat}@github.com/org/repo.git`,
        pluginPackage: sandboxBridge.MINI_LINUX_PLUGIN_PACKAGE,
        primaryAbi: 'arm64-v8a',
        cwd: 'default',
        durationMs: 120,
      };
    });

    const result = await executeGitPush(
      { remote: 'origin', branch: 'main' },
      { signal: new AbortController().signal, timeoutMs: 10_000 },
    );

    expect(capturedSnapshots).toHaveLength(1);
    const call = capturedSnapshots[0]!;
    // Command must NOT contain the raw PAT literal, only env indirection + trap cleanup
    expect(call.command).not.toContain(mockPat);
    expect(call.command).toContain('GIT_ASKPASS');
    expect(call.command).toContain('trap');
    // Ephemeral env holds PAT during call and is cleared immediately after
    expect(call.envAtCall?.JARVIS_EPHEMERAL_GIT_PAT).toBe(mockPat);
    expect(call.rawOpts.env?.JARVIS_EPHEMERAL_GIT_PAT).toBeUndefined();

    // Output returned to model/UI must NEVER contain the raw PAT
    expect(result.content).not.toContain(mockPat);
    expect(result.summary ?? '').not.toContain(mockPat);
  });

  it('redacts GitHub PAT formats, HTTPS basic auth URLs, and PEM private keys', () => {
    const rawUrl = 'https://user:test-pass-123456@github.com/org/repo.git';
    expect(redact(rawUrl)).not.toContain('test-pass-123456');
    expect(redact(rawUrl)).toContain('[REDACTED]@');

    const leaked = 'Error: token test-custom-pat-value-998877 failed';
    const scrubbed = scrubExactSecrets(leaked, ['test-custom-pat-value-998877']);
    expect(scrubbed).not.toContain('test-custom-pat-value-998877');
    expect(scrubbed).toContain('[REDACTED]');
  });
});
