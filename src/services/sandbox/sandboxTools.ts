import { Platform } from 'react-native';
import {
  cancelCommand,
  cancelCommandById,
  createWorkspace,
  deleteWorkspaceEntry,
  execCommand,
  execCommandStream,
  execInPlugin,
  getPluginStatus,
  listWorkspaceFiles,
  listWorkspaceFilesV2,
  listWorkspaces,
  readWorkspaceFile,
  readWorkspaceFileChunk,
  searchWorkspaceFiles,
  startAgentForegroundService,
  stopAgentForegroundService,
  switchWorkspace,
  writeWorkspaceFile,
  writeWorkspaceFileV2,
} from '@/services/sandbox/sandboxBridge';
import {
  executeGitCommit,
  executeGitDiff,
  executeGitPush,
  executeGitStatus,
} from '@/services/sandbox/gitCredentialRunner';
import {
  applySandboxPatch,
  validateWorkspaceRelativePath,
} from '@/services/sandbox/patchApplier';
import { useSandboxStore } from '@/stores/sandboxStore';
import {
  ToolExecutionError,
  type AgentTool,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';
import { redact } from '@/utils/redact';

export interface LinuxFileOpsArgs {
  action: 'list' | 'read' | 'write';
  path?: string;
  content?: string;
}

export interface LinuxExecArgs {
  command: string;
  cwd?: string;
}

export type SandboxToolRiskLevel = 'L0' | 'L1' | 'L2' | 'L3';

export interface SandboxJaiToolDefinition {
  name: string;
  label: string;
  description: string;
  riskLevel: SandboxToolRiskLevel;
  allowedArgKeys: readonly string[];
  requiredArgKeys: readonly string[];
  timeoutMs?: number;
  execute(
    args: Record<string, unknown>,
    context: ToolExecutionContext,
  ): Promise<ToolExecutionResult>;
}

export const SANDBOX_CODEX_TOOL_NAMES = [
  'list_workspaces',
  'create_workspace',
  'switch_workspace',
  'list_files',
  'read_file',
  'search_files',
  'write_file',
  'apply_patch',
  'run_command',
  'cancel_command',
  'git_status',
  'git_diff',
  'git_commit',
  'git_push',
] as const;

export type SandboxCodexToolName = (typeof SANDBOX_CODEX_TOOL_NAMES)[number];

type StreamableToolExecutionContext = ToolExecutionContext & {
  onOutputUpdate?: (preview: string) => void;
};

function getSandboxRuntimeState(): {
  codingModeEnabled: boolean;
  activeWorkspaceId: string;
  runtimeState?: string;
  setActiveWorkspaceId?: (id: string) => void;
} {
  const state = useSandboxStore.getState() as {
    codingModeEnabled: boolean;
    activeWorkspaceId?: string;
    health?: { runtimeState?: string } | null;
    setActiveWorkspaceId?: (id: string) => void;
  };
  return {
    codingModeEnabled: state.codingModeEnabled,
    activeWorkspaceId: state.activeWorkspaceId?.trim() || 'default',
    runtimeState: state.health?.runtimeState,
    setActiveWorkspaceId: state.setActiveWorkspaceId,
  };
}

function assertCodingModeEnabled(): void {
  if (!useSandboxStore.getState().codingModeEnabled) {
    throw new ToolExecutionError(
      '随身编程沙盒模式未开启，请先在对话页开启「随身编程沙盒」开关。',
      'not_configured',
    );
  }
}

function assertNotSafeMode(): void {
  const { runtimeState } = getSandboxRuntimeState();
  if (runtimeState === 'SAFE_MODE') {
    throw new ToolExecutionError(
      '随身编程沙盒当前处于安全模式（SAFE_MODE），已暂停命令执行，请先在沙盒设置中恢复或重建运行环境。',
      'not_configured',
    );
  }
}

function resolveWorkspaceArg(rawWorkspace?: unknown): string {
  if (typeof rawWorkspace === 'string' && rawWorkspace.trim().length > 0) {
    return validateRelativeWorkspaceName(rawWorkspace);
  }
  return getSandboxRuntimeState().activeWorkspaceId;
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

export const SANDBOX_OUTPUT_MAX_CHARS = 4_000;
export const DEFAULT_LOCAL_SANDBOX_TIMEOUT_MS = 30_000;
const DEFAULT_CODEX_RUN_COMMAND_TIMEOUT_MS = 60_000;
const MAX_CODEX_RUN_COMMAND_TIMEOUT_MS = 300_000;

const DANGEROUS_COMMAND_PATTERNS: readonly RegExp[] = [
  /\brm\s+-[a-zA-Z]*[rR][a-zA-Z]*f[a-zA-Z]*\s+(\/|\*|\.\.|~|\.)(?:\s|$|\/)/,
  /\brm\s+-[a-zA-Z]*f[a-zA-Z]*[rR][a-zA-Z]*\s+(\/|\*|\.\.|~|\.)(?:\s|$|\/)/,
  /\brm\s+-rf\s+\//i,
  /\bmkfs(\.[a-z0-9]+)?\b/i,
  /\bdd\s+if=/i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;?\s*:/,
  /\b(shutdown|reboot|poweroff|halt)\b/i,
  /\bchmod\s+-R\s+777\s+\//i,
  />\s*\/dev\/sd[a-z]/i,
  /\b(fdisk|parted)\b/i,
];

/**
 * 校验相对工作区名称，拒绝绝对路径、`..`、`~` 及空字节。
 */
export function validateRelativeWorkspaceName(workspace?: unknown): string {
  if (workspace === undefined || workspace === null) {
    return 'default';
  }
  if (typeof workspace !== 'string') {
    throw new ToolExecutionError('workspace 必须是字符串。', 'invalid_arguments');
  }
  const trimmed = workspace.trim();
  if (trimmed.length === 0) {
    return 'default';
  }
  if (
    trimmed.includes('\0') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\') ||
    trimmed.startsWith('~') ||
    /^[a-zA-Z]:/.test(trimmed) ||
    trimmed.split(/[\\/]/).some((seg) => seg === '..')
  ) {
    throw new ToolExecutionError(
      'workspace 必须是安全的相对目录名，禁止绝对路径或包含 ".."。',
      'invalid_arguments',
    );
  }
  return trimmed;
}

export function isDangerousSandboxCommand(command: string): boolean {
  const normalized = command.trim();
  return DANGEROUS_COMMAND_PATTERNS.some((pattern) => pattern.test(normalized));
}

function truncateSandboxOutput(text: string, maxChars = SANDBOX_OUTPUT_MAX_CHARS): string {
  if (text.length <= maxChars) {
    return text;
  }
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n... [已截断 ${omitted} 字符]`;
}

export async function isLocalSandboxToolAvailable(): Promise<boolean> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return false;
  }
  try {
    const status = await getPluginStatus();
    return status.rootfsReady === true;
  } catch {
    return false;
  }
}

export interface RunLocalSandboxDeps {
  confirmDangerousCommand?: (command: string) => Promise<boolean>;
}

export function createRunLocalSandboxTool(
  deps?: RunLocalSandboxDeps,
): AgentTool<Record<string, unknown>> {
  return {
    name: 'run_local_sandbox',
    description:
      Platform.OS === 'ios'
        ? '在用户 iPhone 本地原生沙盒（Python 3 / Node (JavaScriptCore) / Git (libgit2) / Shell）中执行命令并返回输出。适用于文件处理、Python/JS 脚本运行、Git 版本管理与代码验证。'
        : '在用户手机本地 Android Mini-Linux 沙盒（Python 3.12 / Node 22 / Git）中执行命令并返回输出。适用于本地跑脚本、计算、代码验证等任务。',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: '要在本地 Mini-Linux 沙盒中执行的 Shell 命令',
        },
        workspace: {
          type: 'string',
          description: '可选的相对工作区名称（默认 "default"，禁止绝对路径与 ".."）',
        },
        summary: {
          type: 'string',
          description: '简短中文说明本次本地运行的目的，用于向用户展示',
        },
      },
      required: ['command'],
      additionalProperties: false,
    },
    timeoutMs: DEFAULT_LOCAL_SANDBOX_TIMEOUT_MS,
    async execute(
      args: Record<string, unknown>,
      context: ToolExecutionContext,
    ): Promise<ToolExecutionResult> {
      if (context.signal.aborted) {
        throw new ToolExecutionError('本地沙盒执行已中止。', 'aborted');
      }

      const command = typeof args.command === 'string' ? args.command.trim() : '';
      if (!command) {
        throw new ToolExecutionError('run_local_sandbox 必须提供非空 command。', 'invalid_arguments');
      }

      const workspace = validateRelativeWorkspaceName(args.workspace);

      if (isDangerousSandboxCommand(command)) {
        if (deps?.confirmDangerousCommand) {
          const approved = await deps.confirmDangerousCommand(command);
          if (!approved) {
            throw new ToolExecutionError('用户拒绝执行高危本地沙盒命令。', 'aborted');
          }
        } else {
          throw new ToolExecutionError(
            '出于安全保护，已拦截高危破坏性命令（如全盘删除、格式化或系统关机指令）。',
            'invalid_arguments',
          );
        }
      }

      const onAbort = () => {
        void cancelCommand();
      };
      context.signal.addEventListener('abort', onAbort, { once: true });

      try {
        const res = await new Promise<Awaited<ReturnType<typeof execCommand>>>(
          (resolve, reject) => {
            if (context.signal.aborted) {
              reject(new ToolExecutionError('本地沙盒执行已中止。', 'aborted'));
              return;
            }
            const abortHandler = () => {
              reject(new ToolExecutionError('本地沙盒执行已中止或超时。', 'aborted'));
            };
            context.signal.addEventListener('abort', abortHandler, { once: true });
            execCommand(command, workspace)
              .then((execRes) => {
                context.signal.removeEventListener('abort', abortHandler);
                resolve(execRes);
              })
              .catch((err) => {
                context.signal.removeEventListener('abort', abortHandler);
                reject(err);
              });
          },
        );

        const stdout = truncateSandboxOutput(res.stdout ?? '');
        const stderr = truncateSandboxOutput(res.stderr ?? '');
        const combinedPreview = [stdout.trim(), stderr.trim()]
          .filter(Boolean)
          .join('\n')
          .trim();
        const preview =
          combinedPreview.length > 0
            ? truncateSandboxOutput(combinedPreview, 1200)
            : `退出码 ${res.exitCode}`;

        return {
          content: JSON.stringify(
            {
              status: res.status,
              exitCode: res.exitCode,
              workspace,
              stdout,
              stderr,
            },
            null,
            2,
          ),
          summary: res.exitCode === 0 ? '本地执行完成' : `退出码 ${res.exitCode}`,
          outputPreview: preview,
        };
      } finally {
        context.signal.removeEventListener('abort', onAbort);
      }
    },
  };
}

async function readFullWorkspaceFile(workspaceId: string, relPath: string): Promise<string> {
  const chunkSize = 128 * 1024;
  let offsetBytes = 0;
  let buffer = '';
  for (let i = 0; i < 128; i += 1) {
    const chunk = await readWorkspaceFileChunk({
      workspaceId,
      path: relPath,
      offsetBytes,
      maxBytes: chunkSize,
    });
    buffer += chunk.content;
    if (!chunk.truncated || chunk.readBytes <= 0) {
      break;
    }
    offsetBytes += chunk.readBytes;
  }
  return buffer;
}

interface CodexToolSpec {
  name: SandboxCodexToolName;
  label: string;
  description: string;
  riskLevel: SandboxToolRiskLevel;
  parameters: AgentTool['parameters'];
  timeoutMs: number;
  execute: (
    args: Record<string, unknown>,
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
}

function buildCodexToolSpecs(deps?: RunLocalSandboxDeps): readonly CodexToolSpec[] {
  return [
    {
      name: 'list_workspaces',
      label: '列出工作区',
      description: '列出本地随身编程沙盒中的所有独立工作区及其活跃状态。',
      riskLevel: 'L0',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      timeoutMs: 10_000,
      async execute(_args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const res = await listWorkspaces();
        return {
          content: JSON.stringify(res, null, 2),
          summary: `共 ${res.workspaces.length} 个工作区（当前：${res.activeWorkspaceId}）`,
        };
      },
    },
    {
      name: 'create_workspace',
      label: '创建工作区',
      description: '在本地随身编程沙盒中创建一个新的独立项目工作区。',
      riskLevel: 'L1',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: '新工作区名称（仅允许安全相对目录名）',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      timeoutMs: 10_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const name = validateRelativeWorkspaceName(args.name);
        const res = await createWorkspace(name);
        return {
          content: JSON.stringify(res, null, 2),
          summary: `已创建工作区 ${res.workspace?.name ?? name}`,
        };
      },
    },
    {
      name: 'switch_workspace',
      label: '切换工作区',
      description: '切换随身编程沙盒的当前活跃工作区。',
      riskLevel: 'L1',
      parameters: {
        type: 'object',
        properties: {
          workspace: {
            type: 'string',
            description: '目标工作区 ID 或名称',
          },
        },
        required: ['workspace'],
        additionalProperties: false,
      },
      timeoutMs: 10_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const target = validateRelativeWorkspaceName(args.workspace);
        const res = await switchWorkspace(target);
        const runtime = getSandboxRuntimeState();
        if (runtime.setActiveWorkspaceId && res.activeWorkspaceId) {
          runtime.setActiveWorkspaceId(res.activeWorkspaceId);
        }
        return {
          content: JSON.stringify(res, null, 2),
          summary: `已切换到工作区 ${res.activeWorkspaceId}`,
        };
      },
    },
    {
      name: 'list_files',
      label: '列出工作区文件',
      description: '列出沙盒工作区指定目录下的文件和子目录，支持递归遍历。',
      riskLevel: 'L0',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '工作区相对路径，留空表示根目录',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
          recursive: {
            type: 'boolean',
            description: '是否递归列出子目录',
          },
          max_depth: {
            type: 'number',
            description: '递归最大深度（默认 3）',
          },
        },
        additionalProperties: false,
      },
      timeoutMs: 15_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const workspaceId = resolveWorkspaceArg(args.workspace);
        const relPath = validateWorkspaceRelativePath(args.path, { allowEmpty: true });
        const recursive = args.recursive === true;
        const maxDepth =
          typeof args.max_depth === 'number' && Number.isFinite(args.max_depth)
            ? Math.max(1, Math.min(10, Math.floor(args.max_depth)))
            : 3;

        const entries = await listWorkspaceFilesV2({
          workspaceId,
          path: relPath,
          recursive,
          maxDepth,
        });
        return {
          content: JSON.stringify({ workspace: workspaceId, path: relPath || '/', entries }, null, 2),
          summary: `列出 ${relPath || '/'}（${entries.length} 项）`,
        };
      },
    },
    {
      name: 'read_file',
      label: '读取工作区文件',
      description: '读取沙盒工作区文件内容，支持按行范围（start_line / end_line）或字节分片读取。',
      riskLevel: 'L0',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '要读取的文件相对路径',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
          start_line: {
            type: 'number',
            description: '起始行号（从 1 开始，含）',
          },
          end_line: {
            type: 'number',
            description: '结束行号（从 1 开始，含）',
          },
          offset_bytes: {
            type: 'number',
            description: '字节偏移量（仅在未指定行号时生效）',
          },
          max_bytes: {
            type: 'number',
            description: '单次最大读取字节数',
          },
        },
        required: ['path'],
        additionalProperties: false,
      },
      timeoutMs: 15_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const workspaceId = resolveWorkspaceArg(args.workspace);
        const relPath = validateWorkspaceRelativePath(args.path);
        const startLine =
          typeof args.start_line === 'number' && Number.isFinite(args.start_line)
            ? Math.max(1, Math.floor(args.start_line))
            : undefined;
        const endLine =
          typeof args.end_line === 'number' && Number.isFinite(args.end_line)
            ? Math.max(1, Math.floor(args.end_line))
            : undefined;
        const offsetBytes =
          typeof args.offset_bytes === 'number' && Number.isFinite(args.offset_bytes)
            ? Math.max(0, Math.floor(args.offset_bytes))
            : undefined;
        const maxBytes =
          typeof args.max_bytes === 'number' && Number.isFinite(args.max_bytes)
            ? Math.max(1024, Math.min(256 * 1024, Math.floor(args.max_bytes)))
            : undefined;

        const res = await readWorkspaceFileChunk({
          workspaceId,
          path: relPath,
          ...(startLine !== undefined ? { startLine } : {}),
          ...(endLine !== undefined ? { endLine } : {}),
          ...(offsetBytes !== undefined ? { offsetBytes } : {}),
          ...(maxBytes !== undefined ? { maxBytes } : {}),
        });

        const rangeLabel =
          startLine !== undefined || endLine !== undefined
            ? ` (L${startLine ?? 1}-L${endLine ?? res.totalLines})`
            : '';

        return {
          content: JSON.stringify(
            {
              workspace: workspaceId,
              ...res,
              content: redact(res.content),
            },
            null,
            2,
          ),
          summary: `读取 ${relPath}${rangeLabel}`,
        };
      },
    },
    {
      name: 'search_files',
      label: '搜索工作区文件',
      description: '在沙盒工作区按文件名或正文内容检索匹配片段。',
      riskLevel: 'L0',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '检索关键词',
          },
          path: {
            type: 'string',
            description: '限定搜索的子目录相对路径',
          },
          glob: {
            type: 'string',
            description: '可选文件名通配模式（如 *.py）',
          },
          max_results: {
            type: 'number',
            description: '最多返回条数（默认 50）',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
      timeoutMs: 20_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        if (!query) {
          throw new ToolExecutionError('search_files 必须提供非空 query。', 'invalid_arguments');
        }
        const workspaceId = resolveWorkspaceArg(args.workspace);
        const relPath = validateWorkspaceRelativePath(args.path, { allowEmpty: true });
        const glob = typeof args.glob === 'string' ? args.glob.trim() : undefined;
        const maxResults =
          typeof args.max_results === 'number' && Number.isFinite(args.max_results)
            ? Math.max(1, Math.min(200, Math.floor(args.max_results)))
            : 50;

        const res = await searchWorkspaceFiles({
          workspaceId,
          query,
          path: relPath,
          glob,
          maxResults,
        });
        return {
          content: JSON.stringify(res, null, 2),
          summary: `搜索「${query}」命中 ${res.matches.length} 处`,
        };
      },
    },
    {
      name: 'write_file',
      label: '写入工作区文件',
      description: '在沙盒工作区新建或完整覆写文件（自动分片以支持大文件）。',
      riskLevel: 'L2',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '目标文件相对路径',
          },
          content: {
            type: 'string',
            description: '要写入的完整 UTF-8 文本内容',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      timeoutMs: 20_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const workspaceId = resolveWorkspaceArg(args.workspace);
        const relPath = validateWorkspaceRelativePath(args.path);
        if (typeof args.content !== 'string') {
          throw new ToolExecutionError('write_file 必须提供字符串 content。', 'invalid_arguments');
        }
        const res = await writeWorkspaceFileV2({
          workspaceId,
          path: relPath,
          content: args.content,
        });
        return {
          content: JSON.stringify({ workspace: workspaceId, ...res }, null, 2),
          summary: `写入 ${res.path}（${res.bytes} B）`,
        };
      },
    },
    {
      name: 'apply_patch',
      label: '应用代码补丁',
      description:
        '原子化应用代码补丁（支持 Codex V4A、标准 Unified Diff 与单文件 @@ hunk）；任何一处上下文不匹配均不会落盘。',
      riskLevel: 'L2',
      parameters: {
        type: 'object',
        properties: {
          patch: {
            type: 'string',
            description: '补丁正文（Codex V4A / Unified Diff / 单文件 @@ hunk）',
          },
          path: {
            type: 'string',
            description: '可选单文件目标路径（仅当 patch 为裸 @@ hunk 时使用）',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        required: ['patch'],
        additionalProperties: false,
      },
      timeoutMs: 30_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const workspaceId = resolveWorkspaceArg(args.workspace);
        const patch = typeof args.patch === 'string' ? args.patch : '';
        const path = typeof args.path === 'string' ? args.path : undefined;

        const summary = await applySandboxPatch(
          { patch, path },
          {
            readFile: (relPath) => readFullWorkspaceFile(workspaceId, relPath),
            writeFile: async (relPath, content) => {
              await writeWorkspaceFileV2({ workspaceId, path: relPath, content });
            },
            deleteFile: async (relPath) => {
              await deleteWorkspaceEntry(relPath, workspaceId);
            },
          },
        );

        const totalFiles =
          summary.modifiedFiles.length +
          summary.addedFiles.length +
          summary.deletedFiles.length;
        return {
          content: JSON.stringify({ workspace: workspaceId, ...summary }, null, 2),
          summary: `已修补 ${totalFiles} 个文件（+${summary.linesAdded} / -${summary.linesRemoved}）`,
        };
      },
    },
    {
      name: 'run_command',
      label: '运行沙盒命令',
      description:
        '在本地 Mini-Linux 沙盒工作区中流式执行 Shell 命令，支持实时输出、超时保护、前台保活与中止取消。',
      riskLevel: 'L3',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: '要执行的 Shell 命令',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
          cwd: {
            type: 'string',
            description: '可选工作区内相对子目录',
          },
          timeout_ms: {
            type: 'number',
            description: '命令超时毫秒数（默认 60000，上限 300000）',
          },
          summary: {
            type: 'string',
            description: '简短中文说明本次运行目的',
          },
        },
        required: ['command'],
        additionalProperties: false,
      },
      timeoutMs: DEFAULT_CODEX_RUN_COMMAND_TIMEOUT_MS,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('沙盒命令执行已中止。', 'aborted');
        }
        assertNotSafeMode();

        const command = typeof args.command === 'string' ? args.command.trim() : '';
        if (!command) {
          throw new ToolExecutionError('run_command 必须提供非空 command。', 'invalid_arguments');
        }

        const workspaceId = resolveWorkspaceArg(args.workspace);
        const cwd = validateWorkspaceRelativePath(args.cwd, { allowEmpty: true });
        const rawTimeout =
          typeof args.timeout_ms === 'number' && Number.isFinite(args.timeout_ms)
            ? Math.floor(args.timeout_ms)
            : context.timeoutMs || DEFAULT_CODEX_RUN_COMMAND_TIMEOUT_MS;
        const timeoutMs = Math.max(1_000, Math.min(MAX_CODEX_RUN_COMMAND_TIMEOUT_MS, rawTimeout));

        if (isDangerousSandboxCommand(command)) {
          if (deps?.confirmDangerousCommand) {
            const approved = await deps.confirmDangerousCommand(command);
            if (!approved) {
              throw new ToolExecutionError('用户拒绝执行高危沙盒命令。', 'aborted');
            }
          } else {
            throw new ToolExecutionError(
              '出于安全保护，已拦截高危破坏性命令（如全盘删除、格式化或系统关机指令）。',
              'invalid_arguments',
            );
          }
        }

        const requestId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const streamCtx = context as StreamableToolExecutionContext;
        let rollingPreview = '';

        const onAbort = () => {
          void cancelCommandById(requestId);
        };
        context.signal.addEventListener('abort', onAbort, { once: true });

        await startAgentForegroundService(`运行命令：${command.slice(0, 36)}`).catch(() => false);
        let timer: ReturnType<typeof setTimeout> | null = null;
        let timedOut = false;

        try {
          const res = await new Promise<Awaited<ReturnType<typeof execCommandStream>>>(
            (resolve, reject) => {
              if (context.signal.aborted) {
                reject(new ToolExecutionError('沙盒命令执行已中止。', 'aborted'));
                return;
              }
              const abortHandler = () => {
                reject(new ToolExecutionError('沙盒命令执行已中止。', 'aborted'));
              };
              context.signal.addEventListener('abort', abortHandler, { once: true });

              timer = setTimeout(() => {
                timedOut = true;
                void cancelCommandById(requestId);
                context.signal.removeEventListener('abort', abortHandler);
                reject(
                  new ToolExecutionError(
                    `沙盒命令执行超时（${timeoutMs}ms）。`,
                    'timeout',
                  ),
                );
              }, timeoutMs);

              execCommandStream(
                {
                  requestId,
                  command,
                  workspaceId,
                  cwd,
                  timeoutMs,
                },
                (evt) => {
                  if (!evt.chunk) return;
                  rollingPreview = `${rollingPreview}${evt.chunk}`.slice(-2_000);
                  streamCtx.onOutputUpdate?.(redact(rollingPreview));
                },
              )
                .then((execRes) => {
                  if (timer !== null) clearTimeout(timer);
                  context.signal.removeEventListener('abort', abortHandler);
                  if (!timedOut) {
                    resolve(execRes);
                  }
                })
                .catch((err) => {
                  if (timer !== null) clearTimeout(timer);
                  context.signal.removeEventListener('abort', abortHandler);
                  if (!timedOut) {
                    reject(err);
                  }
                });
            },
          );

          const stdout = truncateSandboxOutput(redact(res.stdout ?? ''));
          const stderr = truncateSandboxOutput(redact(res.stderr ?? ''));
          const combined = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n').trim();
          const preview =
            combined.length > 0
              ? truncateSandboxOutput(combined, 1_200)
              : `退出码 ${res.exitCode}`;

          return {
            content: JSON.stringify(
              {
                requestId: res.requestId ?? requestId,
                status: res.status,
                exitCode: res.exitCode,
                workspace: workspaceId,
                cwd: cwd || '/',
                durationMs: res.durationMs,
                stdout,
                stderr,
              },
              null,
              2,
            ),
            summary: res.exitCode === 0 ? '命令执行完成' : `退出码 ${res.exitCode}`,
            outputPreview: preview,
          };
        } finally {
          if (timer !== null) clearTimeout(timer);
          context.signal.removeEventListener('abort', onAbort);
          await stopAgentForegroundService().catch(() => false);
        }
      },
    },
    {
      name: 'cancel_command',
      label: '取消沙盒命令',
      description: '取消当前正在运行的沙盒命令（可按 request_id 精确终止进程组）。',
      riskLevel: 'L1',
      parameters: {
        type: 'object',
        properties: {
          request_id: {
            type: 'string',
            description: '可选命令请求 ID，留空则取消当前运行命令',
          },
        },
        additionalProperties: false,
      },
      timeoutMs: 10_000,
      async execute(args, context) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('操作已中止。', 'aborted');
        }
        const requestId =
          typeof args.request_id === 'string' && args.request_id.trim().length > 0
            ? args.request_id.trim()
            : null;
        const cancelled = await cancelCommandById(requestId);
        return {
          content: JSON.stringify({ cancelled, requestId }, null, 2),
          summary: cancelled ? '已发送取消指令' : '当前无运行中的命令',
        };
      },
    },
    {
      name: 'git_status',
      label: 'Git 状态',
      description: '查看当前沙盒工作区的 Git 分支与文件变更状态。',
      riskLevel: 'L0',
      parameters: {
        type: 'object',
        properties: {
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        additionalProperties: false,
      },
      timeoutMs: 30_000,
      execute: (args, context) => executeGitStatus(args, context),
    },
    {
      name: 'git_diff',
      label: 'Git 差异',
      description: '查看当前沙盒工作区的 Git diff（支持已暂存与指定路径）。',
      riskLevel: 'L0',
      parameters: {
        type: 'object',
        properties: {
          staged: {
            type: 'boolean',
            description: '是否查看已暂存（--cached）差异',
          },
          path: {
            type: 'string',
            description: '可选相对文件路径',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        additionalProperties: false,
      },
      timeoutMs: 30_000,
      execute: (args, context) => executeGitDiff(args, context),
    },
    {
      name: 'git_commit',
      label: 'Git 提交',
      description: '暂存变更并在沙盒工作区创建 Git 提交（未配置作者时自动回退默认署名）。',
      riskLevel: 'L2',
      parameters: {
        type: 'object',
        properties: {
          message: {
            type: 'string',
            description: '提交说明',
          },
          files: {
            type: 'array',
            items: { type: 'string' },
            description: '可选要暂存的相对路径列表，留空则 git add -A',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        required: ['message'],
        additionalProperties: false,
      },
      timeoutMs: 30_000,
      execute: (args, context) => executeGitCommit(args, context),
    },
    {
      name: 'git_push',
      label: 'Git 推送',
      description:
        '将沙盒工作区提交推送到远程仓库；凭据仅在单次推送时临时注入内存环境并在结束后立即销毁。',
      riskLevel: 'L3',
      parameters: {
        type: 'object',
        properties: {
          remote: {
            type: 'string',
            description: '远程仓库名（默认 origin）',
          },
          branch: {
            type: 'string',
            description: '可选目标分支名',
          },
          set_upstream: {
            type: 'boolean',
            description: '是否同时设置上游分支（-u）',
          },
          workspace: {
            type: 'string',
            description: '可选工作区名称，默认使用当前活跃工作区',
          },
        },
        additionalProperties: false,
      },
      timeoutMs: 60_000,
      execute: (args, context) => executeGitPush(args, context),
    },
  ];
}

export function createCodexSandboxTools(
  deps?: RunLocalSandboxDeps,
): readonly AgentTool<Record<string, unknown>>[] {
  return buildCodexToolSpecs(deps).map((spec) => ({
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    timeoutMs: spec.timeoutMs,
    execute: spec.execute,
  }));
}

export function createSandboxJaiToolDefinitions(
  deps?: RunLocalSandboxDeps,
): readonly SandboxJaiToolDefinition[] {
  return buildCodexToolSpecs(deps).map((spec) => ({
    name: spec.name,
    label: spec.label,
    description: spec.description,
    riskLevel: spec.riskLevel,
    allowedArgKeys: Object.keys(spec.parameters.properties),
    requiredArgKeys: spec.parameters.required ?? [],
    timeoutMs: spec.timeoutMs,
    execute: spec.execute,
  }));
}

export async function resolveLocalSandboxTools(): Promise<readonly AgentTool[]> {
  const available = await isLocalSandboxToolAvailable();
  if (!available) {
    return [];
  }
  if (useSandboxStore.getState().codingModeEnabled) {
    return [createRunLocalSandboxTool(), ...createCodexSandboxTools()];
  }
  return [createRunLocalSandboxTool()];
}
