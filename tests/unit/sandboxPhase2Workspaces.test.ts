import { NativeModules, Platform } from 'react-native';
import {
  BINDER_WRITE_CHUNK_BYTES,
  LARGE_FILE_READONLY_BYTES,
} from '@/services/sandbox/sandboxTypes';
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  renameWorkspace,
  switchWorkspace,
  writeWorkspaceFileV2,
  readWorkspaceFileChunk,
} from '@/services/sandbox/sandboxBridge';
import { validateWorkspaceRelativePath } from '@/services/sandbox/patchApplier';
import { useSandboxStore } from '@/stores/sandboxStore';
import { ToolExecutionError } from '@/types/tools';

describe('Phase 2 multi-workspace CRUD, path traversal guard, and chunked I/O', () => {
  const originalOs = Platform.OS;
  const originalJarvisSandbox = NativeModules.JarvisSandbox;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    NativeModules.JarvisSandbox = originalJarvisSandbox;
    useSandboxStore.setState({
      workspaces: [
        {
          id: 'default',
          name: 'default',
          createdAt: 1000,
          updatedAt: 1000,
          sizeBytes: 0,
          fileCount: 0,
          isActive: true,
        },
      ],
      activeWorkspaceId: 'default',
      activeWorkspaceName: 'default',
    });
    jest.restoreAllMocks();
  });

  it('supports create, switch, rename, and safe delete across isolated workspaces', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const workspaces = [
      { id: 'default', name: 'default', createdAt: 1000, updatedAt: 1000, sizeBytes: 120, fileCount: 2, isActive: true },
    ];
    let activeId = 'default';

    const manageWorkspaces = jest.fn(async (raw: string) => {
      const req = JSON.parse(raw) as { action: string; id?: string; name?: string; newName?: string };
      if (req.action === 'list') {
        return JSON.stringify({
          ok: true,
          activeWorkspaceId: activeId,
          workspaces: workspaces.map((w) => ({ ...w, isActive: w.id === activeId })),
        });
      }
      if (req.action === 'create') {
        const created = {
          id: `ws-${workspaces.length + 1}`,
          name: req.name ?? 'untitled',
          createdAt: 2000,
          updatedAt: 2000,
          sizeBytes: 0,
          fileCount: 0,
          isActive: false,
        };
        workspaces.push(created);
        return JSON.stringify({
          ok: true,
          activeWorkspaceId: activeId,
          workspace: created,
          workspaces,
        });
      }
      if (req.action === 'switch') {
        const found = workspaces.find((w) => w.id === req.id || w.name === req.id);
        if (!found) return JSON.stringify({ ok: false, activeWorkspaceId: activeId, errorMessage: '工作区不存在' });
        activeId = found.id;
        return JSON.stringify({
          ok: true,
          activeWorkspaceId: activeId,
          workspace: found,
          workspaces: workspaces.map((w) => ({ ...w, isActive: w.id === activeId })),
        });
      }
      if (req.action === 'rename') {
        const found = workspaces.find((w) => w.id === req.id);
        if (!found) return JSON.stringify({ ok: false, activeWorkspaceId: activeId, errorMessage: '工作区不存在' });
        found.name = req.newName ?? found.name;
        return JSON.stringify({
          ok: true,
          activeWorkspaceId: activeId,
          workspace: found,
          workspaces,
        });
      }
      if (req.action === 'delete') {
        if (workspaces.length <= 1) {
          return JSON.stringify({
            ok: false,
            activeWorkspaceId: activeId,
            errorMessage: '至少需要保留一个工作区',
          });
        }
        const idx = workspaces.findIndex((w) => w.id === req.id);
        if (idx >= 0) workspaces.splice(idx, 1);
        if (activeId === req.id) {
          activeId = workspaces[0]!.id;
        }
        return JSON.stringify({
          ok: true,
          activeWorkspaceId: activeId,
          workspaces: workspaces.map((w) => ({ ...w, isActive: w.id === activeId })),
        });
      }
      return JSON.stringify({ ok: false, activeWorkspaceId: activeId, errorMessage: 'unknown' });
    });

    NativeModules.JarvisSandbox = { manageWorkspaces };

    const created = await createWorkspace('量化策略');
    expect(created.ok).toBe(true);
    expect(created.workspace?.name).toBe('量化策略');

    const switched = await switchWorkspace(created.workspace!.id);
    expect(switched.activeWorkspaceId).toBe(created.workspace!.id);

    const renamed = await renameWorkspace(created.workspace!.id, '量化策略-V2');
    expect(renamed.workspace?.name).toBe('量化策略-V2');

    const listed = await listWorkspaces();
    expect(listed.workspaces).toHaveLength(2);
    expect(listed.activeWorkspaceId).toBe(created.workspace!.id);

    // Deleting active workspace safely falls back to remaining workspace
    const deleted = await deleteWorkspace(created.workspace!.id);
    expect(deleted.activeWorkspaceId).toBe('default');

    // Deleting the last remaining workspace is blocked
    await expect(deleteWorkspace('default')).rejects.toThrow(/保留一个工作区/);
  });

  it('blocks path traversal, absolute paths, drive letters, and null bytes', () => {
    expect(validateWorkspaceRelativePath('src/app.py')).toBe('src/app.py');
    expect(validateWorkspaceRelativePath('uploads/金豆大转盘抽奖.py')).toBe(
      'uploads/金豆大转盘抽奖.py',
    );
    expect(validateWorkspaceRelativePath('', { allowEmpty: true })).toBe('');

    const badPaths = [
      '../secret.txt',
      'a/../../etc/passwd',
      '/etc/passwd',
      '\\windows\\system32',
      '~/private',
      'C:\\Users\\admin\\file.txt',
      'bad\0name.txt',
    ];
    for (const p of badPaths) {
      expect(() => validateWorkspaceRelativePath(p)).toThrow(ToolExecutionError);
    }
  });

  it('chunks large writes across Binder and flags large read-only files', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const writeCalls: Array<{ append: boolean; len: number }> = [];
    let stored = '';

    NativeModules.JarvisSandbox = {
      workspaceFileOp: jest.fn(async (raw: string) => {
        const op = JSON.parse(raw) as {
          action: string;
          path: string;
          content?: string;
          append?: boolean;
          offsetBytes?: number;
          maxBytes?: number;
        };
        if (op.action === 'write') {
          const chunk = op.content ?? '';
          writeCalls.push({ append: Boolean(op.append), len: chunk.length });
          stored = op.append ? stored + chunk : chunk;
          return JSON.stringify({ ok: true, path: op.path, bytes: chunk.length, totalBytes: stored.length });
        }
        if (op.action === 'read') {
          const offset = op.offsetBytes ?? 0;
          const maxBytes = op.maxBytes ?? 65536;
          const slice = stored.slice(offset, offset + maxBytes);
          return JSON.stringify({
            ok: true,
            path: op.path,
            content: slice,
            totalBytes: stored.length,
            totalLines: stored.split('\n').length,
            offsetBytes: offset,
            readBytes: slice.length,
            truncated: offset + slice.length < stored.length,
            readOnlyLargeFile: stored.length > LARGE_FILE_READONLY_BYTES,
          });
        }
        return JSON.stringify({ ok: false });
      }),
    };

    const bigPayload = 'A'.repeat(BINDER_WRITE_CHUNK_BYTES + 25_000);
    const writeRes = await writeWorkspaceFileV2({
      workspaceId: 'default',
      path: 'uploads/huge.log',
      content: bigPayload,
    });
    expect(writeRes.ok).toBe(true);
    expect(writeCalls.length).toBe(2);
    expect(writeCalls[0]?.append).toBe(false);
    expect(writeCalls[1]?.append).toBe(true);
    expect(stored.length).toBe(bigPayload.length);

    const readChunk = await readWorkspaceFileChunk({
      workspaceId: 'default',
      path: 'uploads/huge.log',
      offsetBytes: 0,
      maxBytes: 65_536,
    });
    expect(readChunk.readOnlyLargeFile).toBe(true);
    expect(readChunk.truncated).toBe(true);
    expect(readChunk.readBytes).toBe(65_536);
  });
});
