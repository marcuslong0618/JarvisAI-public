import {
  cancelCommandById,
  execCommandStream,
} from '@/services/sandbox/sandboxBridge';
import { validateWorkspaceRelativePath } from '@/services/sandbox/patchApplier';
import { getSandboxGitCredentialStore } from '@/services/security/apiKeyStore';
import { useSandboxStore } from '@/stores/sandboxStore';
import {
  ToolExecutionError,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';
import { redact, scrubExactSecrets } from '@/utils/redact';

const GIT_OUTPUT_MAX_CHARS = 6_000;
const DEFAULT_GIT_TIMEOUT_MS = 60_000;

/**
 * POSIX 单引号安全转义，避免参数中的空格与 Shell 元字符被解释。
 */
export function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/**
 * 校验 Git 分支名或远程名，防止选项注入（如 `--upload-pack=...`）与 Shell 注入。
 */
export function validateGitRefName(ref: string, label: string): string {
  if (typeof ref !== 'string') {
    throw new ToolExecutionError(`${label} 必须是字符串。`, 'invalid_arguments');
  }
  const trimmed = ref.trim();
  if (trimmed.length === 0) {
    throw new ToolExecutionError(`${label} 不能为空。`, 'invalid_arguments');
  }
  if (trimmed.startsWith('-')) {
    throw new ToolExecutionError(`${label} 不能以 "-" 开头。`, 'invalid_arguments');
  }
  if (
    /\s/.test(trimmed) ||
    /[;&|`$<>\\'"()!{}[\]*?~^:\x00-\x1f\x7f]/.test(trimmed) ||
    trimmed.includes('..') ||
    trimmed.includes('@{') ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.endsWith('.') ||
    trimmed.endsWith('.lock')
  ) {
    throw new ToolExecutionError(
      `非法 ${label}「${trimmed}」：包含不允许的字符或路径片段。`,
      'invalid_arguments',
    );
  }
  return trimmed;
}

function resolveActiveWorkspaceId(rawWorkspace?: unknown): string {
  if (typeof rawWorkspace === 'string' && rawWorkspace.trim().length > 0) {
    return validateWorkspaceRelativePath(rawWorkspace);
  }
  const state = useSandboxStore.getState() as { activeWorkspaceId?: string };
  return state.activeWorkspaceId?.trim() || 'default';
}

function truncateGitOutput(text: string, maxChars = GIT_OUTPUT_MAX_CHARS): string {
  if (text.length <= maxChars) {
    return text;
  }
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n... [已截断 ${omitted} 字符]`;
}

function scrubAndRedact(
  text: string,
  exactValues: readonly (string | null | undefined)[] = [],
): string {
  const scrubbed = exactValues.length > 0 ? scrubExactSecrets(text, exactValues) : text;
  return redact(scrubbed);
}

async function runGitCommand(params: {
  command: string;
  workspaceId: string;
  context: ToolExecutionContext;
  env?: Record<string, string>;
  exactValues?: readonly (string | null | undefined)[];
}): Promise<{
  status: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs?: number;
}> {
  if (params.context.signal.aborted) {
    throw new ToolExecutionError('Git 操作已中止。', 'aborted');
  }

  const requestId = `git-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const onAbort = () => {
    void cancelCommandById(requestId);
  };
  params.context.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await execCommandStream({
      requestId,
      command: params.command,
      workspaceId: params.workspaceId,
      timeoutMs: params.context.timeoutMs || DEFAULT_GIT_TIMEOUT_MS,
      ...(params.env ? { env: params.env } : {}),
    });

    return {
      status: res.status,
      exitCode: res.exitCode,
      stdout: truncateGitOutput(scrubAndRedact(res.stdout ?? '', params.exactValues)),
      stderr: truncateGitOutput(scrubAndRedact(res.stderr ?? '', params.exactValues)),
      durationMs: res.durationMs,
    };
  } catch (error) {
    if (params.context.signal.aborted) {
      throw new ToolExecutionError('Git 操作已中止。', 'aborted');
    }
    const rawMsg = error instanceof Error ? error.message : 'Git 命令执行失败';
    throw new ToolExecutionError(
      scrubAndRedact(rawMsg, params.exactValues),
      error instanceof ToolExecutionError ? error.code : 'upstream_error',
    );
  } finally {
    params.context.signal.removeEventListener('abort', onAbort);
  }
}

export async function executeGitStatus(
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  const workspaceId = resolveActiveWorkspaceId(args.workspace);
  const res = await runGitCommand({
    command: 'git status --short --branch',
    workspaceId,
    context,
  });

  const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
  return {
    content: JSON.stringify({ workspace: workspaceId, ...res }, null, 2),
    summary: res.exitCode === 0 ? '已获取 Git 状态' : `git status 失败（退出码 ${res.exitCode}）`,
    outputPreview: combined || `退出码 ${res.exitCode}`,
  };
}

export async function executeGitDiff(
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  const workspaceId = resolveActiveWorkspaceId(args.workspace);
  const staged = args.staged === true;
  const relPath =
    typeof args.path === 'string' && args.path.trim().length > 0
      ? validateWorkspaceRelativePath(args.path)
      : '';

  const parts = ['git', 'diff'];
  if (staged) {
    parts.push('--cached');
  }
  if (relPath) {
    parts.push('--', shellQuote(relPath));
  }

  const res = await runGitCommand({
    command: parts.join(' '),
    workspaceId,
    context,
  });

  const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
  return {
    content: JSON.stringify({ workspace: workspaceId, staged, path: relPath || null, ...res }, null, 2),
    summary:
      res.exitCode === 0
        ? combined.length > 0
          ? '已获取 Git 变更差异'
          : '当前无未提交差异'
        : `git diff 失败（退出码 ${res.exitCode}）`,
    outputPreview: combined ? truncateGitOutput(combined, 1_200) : '无差异',
  };
}

export async function executeGitCommit(
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  const workspaceId = resolveActiveWorkspaceId(args.workspace);
  const message = typeof args.message === 'string' ? args.message.trim() : '';
  if (!message) {
    throw new ToolExecutionError('git_commit 必须提供非空 message。', 'invalid_arguments');
  }

  let stageCmd = 'git add -A';
  if (Array.isArray(args.files) && args.files.length > 0) {
    const safeFiles = args.files.map((item) => validateWorkspaceRelativePath(item));
    stageCmd = `git add -- ${safeFiles.map(shellQuote).join(' ')}`;
  }

  const quotedMsg = shellQuote(message);
  const commitCmd = [
    stageCmd,
    `if [ -z "$(git config user.name 2>/dev/null)" ] || [ -z "$(git config user.email 2>/dev/null)" ]; then`,
    `  git -c user.name='JarvisAI' -c user.email='jarvis@local' commit -m ${quotedMsg}`,
    'else',
    `  git commit -m ${quotedMsg}`,
    'fi',
  ].join('\n');

  const res = await runGitCommand({
    command: commitCmd,
    workspaceId,
    context,
  });

  const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
  return {
    content: JSON.stringify({ workspace: workspaceId, ...res }, null, 2),
    summary: res.exitCode === 0 ? 'Git 提交完成' : `git commit 失败（退出码 ${res.exitCode}）`,
    outputPreview: combined || `退出码 ${res.exitCode}`,
  };
}

export async function executeGitPush(
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  const workspaceId = resolveActiveWorkspaceId(args.workspace);
  const remoteRaw = typeof args.remote === 'string' && args.remote.trim().length > 0
    ? args.remote
    : 'origin';
  const remote = validateGitRefName(remoteRaw, 'remote');
  const branch =
    typeof args.branch === 'string' && args.branch.trim().length > 0
      ? validateGitRefName(args.branch, 'branch')
      : '';
  const setUpstream = args.setUpstream === true || args.set_upstream === true;

  const pushParts = ['git', 'push'];
  if (setUpstream) {
    pushParts.push('-u');
  }
  pushParts.push(shellQuote(remote));
  if (branch) {
    pushParts.push(shellQuote(branch));
  }
  const basePushCmd = pushParts.join(' ');

  const store = await getSandboxGitCredentialStore();
  const pushMaterial = await store.readForEphemeralPush();
  let patVal: string | null = pushMaterial.pat;
  let sshVal: string | null = pushMaterial.sshKey;
  let envMap: Record<string, string> | undefined;

  try {
    let command: string;

    if (pushMaterial.mode === 'pat' && patVal) {
      envMap = { JARVIS_EPHEMERAL_GIT_PAT: patVal };
      command = [
        'umask 077',
        'ASKPASS="/tmp/jarvis_askpass_$$"',
        'trap \'rm -f "$ASKPASS"; unset JARVIS_EPHEMERAL_GIT_PAT GIT_ASKPASS\' EXIT INT TERM',
        'cat <<\'EOF\' > "$ASKPASS"',
        '#!/bin/sh',
        'case "$1" in',
        '  *Username*|*username*) printf \'%s\\n\' \'x-access-token\' ;;',
        '  *) printf \'%s\\n\' "$JARVIS_EPHEMERAL_GIT_PAT" ;;',
        'esac',
        'EOF',
        'chmod 700 "$ASKPASS"',
        `GIT_TERMINAL_PROMPT=0 GIT_ASKPASS="$ASKPASS" ${basePushCmd}`,
      ].join('\n');
    } else if (pushMaterial.mode === 'ssh' && sshVal) {
      envMap = { JARVIS_EPHEMERAL_SSH_KEY: sshVal };
      command = [
        'umask 077',
        'KEYFILE="/tmp/jarvis_ssh_$$"',
        'trap \'rm -f "$KEYFILE"; unset JARVIS_EPHEMERAL_SSH_KEY\' EXIT INT TERM',
        'printf \'%s\\n\' "$JARVIS_EPHEMERAL_SSH_KEY" > "$KEYFILE"',
        'chmod 600 "$KEYFILE"',
        `GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="ssh -i \\"$KEYFILE\\" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes" ${basePushCmd}`,
      ].join('\n');
    } else {
      command = `GIT_TERMINAL_PROMPT=0 ${basePushCmd}`;
    }

    const res = await runGitCommand({
      command,
      workspaceId,
      context,
      env: envMap,
      exactValues: [patVal, sshVal],
    });

    const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
    return {
      content: JSON.stringify(
        {
          workspace: workspaceId,
          remote,
          branch: branch || null,
          mode: pushMaterial.mode,
          ...res,
        },
        null,
        2,
      ),
      summary: res.exitCode === 0 ? `已推送到 ${remote}` : `git push 失败（退出码 ${res.exitCode}）`,
      outputPreview: combined ? truncateGitOutput(combined, 1_200) : `退出码 ${res.exitCode}`,
    };
  } finally {
    if (envMap) {
      for (const k of Object.keys(envMap)) {
        delete envMap[k];
      }
      envMap = undefined;
    }
    patVal = null;
    sshVal = null;
  }
}
