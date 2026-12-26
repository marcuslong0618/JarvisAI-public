import {
  execInPlugin,
  listWorkspaceFiles,
  readWorkspaceFile,
  startAgentForegroundService,
  stopAgentForegroundService,
  writeWorkspaceFile,
} from '@/services/sandbox/sandboxBridge';
import { useSandboxStore } from '@/stores/sandboxStore';
import {
  ToolExecutionError,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';

export interface LinuxFileOpsArgs {
  action: 'list' | 'read' | 'write';
  path?: string;
  content?: string;
}

export interface LinuxExecArgs {
  command: string;
  cwd?: string;
}

function assertCodingModeEnabled(): void {
  if (!useSandboxStore.getState().codingModeEnabled) {
    throw new ToolExecutionError(
      '随身编程沙盒模式未开启，请先在对话页开启「随身编程沙盒」开关。',
      'not_configured',
    );
  }
}

export async function executeLinuxFileOps(
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  if (context.signal.aborted) {
    throw new ToolExecutionError('沙盒文件操作已中止。', 'aborted');
  }
  assertCodingModeEnabled();

  const action = String(args.action ?? '').trim() as LinuxFileOpsArgs['action'];
  const relPath = typeof args.path === 'string' ? args.path.trim() : '';

  if (action === 'list') {
    const entries = await listWorkspaceFiles(relPath);
    return {
      content: JSON.stringify({ action: 'list', path: relPath || '/', entries }, null, 2),
      summary: `列出 /workspace${relPath ? `/${relPath}` : ''}（${entries.length} 项）`,
    };
  }

  if (action === 'read') {
    if (!relPath) {
      throw new ToolExecutionError('read 操作必须提供 path。', 'invalid_arguments');
    }
    const content = await readWorkspaceFile(relPath);
    return {
      content: JSON.stringify({ action: 'read', path: relPath, content }, null, 2),
      summary: `读取 ${relPath}`,
    };
  }

  if (action === 'write') {
    if (!relPath) {
      throw new ToolExecutionError('write 操作必须提供 path。', 'invalid_arguments');
    }
    if (typeof args.content !== 'string') {
      throw new ToolExecutionError('write 操作必须提供字符串 content。', 'invalid_arguments');
    }
    const res = await writeWorkspaceFile(relPath, args.content);
    return {
      content: JSON.stringify({ action: 'write', ...res }, null, 2),
      summary: `写入 ${res.path}（${res.bytes} B）`,
    };
  }

  throw new ToolExecutionError(
    `不支持的 linux_file_ops action：${action}（仅支持 list / read / write）`,
    'invalid_arguments',
  );
}

export async function executeLinuxExec(
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): Promise<ToolExecutionResult> {
  if (context.signal.aborted) {
    throw new ToolExecutionError('沙盒命令执行已中止。', 'aborted');
  }
  assertCodingModeEnabled();

  const command = String(args.command ?? '').trim();
  if (!command) {
    throw new ToolExecutionError('linux_exec 必须提供非空 command。', 'invalid_arguments');
  }
  const cwd = typeof args.cwd === 'string' ? args.cwd.trim() : '';

  const onAbort = () => {
    void stopAgentForegroundService();
  };
  context.signal.addEventListener('abort', onAbort, { once: true });

  await startAgentForegroundService(`执行沙盒命令：${command.slice(0, 36)}`);
  try {
    const res = await execInPlugin(command, cwd);
    return {
      content: JSON.stringify(res, null, 2),
      summary:
        res.status === 'plugin_not_installed'
          ? 'Mini-Linux 插件未安装'
          : `退出码 ${res.exitCode}`,
    };
  } finally {
    context.signal.removeEventListener('abort', onAbort);
    await stopAgentForegroundService();
  }
}
