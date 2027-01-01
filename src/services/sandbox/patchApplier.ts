import { ToolExecutionError } from '@/types/tools';

export interface PatchFileIO {
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
}

export interface ApplyPatchSummary {
  modifiedFiles: string[];
  addedFiles: string[];
  deletedFiles: string[];
  linesAdded: number;
  linesRemoved: number;
}

export interface ValidatePathOptions {
  allowEmpty?: boolean;
}

/**
 * 校验并规范化沙盒工作区内的相对路径。
 * 拒绝空字节、绝对路径、`~`、Windows 盘符以及任何 `..` 路径穿越段。
 */
export function validateWorkspaceRelativePath(
  rawPath: unknown,
  options?: ValidatePathOptions,
): string {
  const allowEmpty = Boolean(options?.allowEmpty);
  if (rawPath === undefined || rawPath === null) {
    if (allowEmpty) return '';
    throw new ToolExecutionError('文件路径不能为空。', 'invalid_arguments');
  }
  if (typeof rawPath !== 'string') {
    throw new ToolExecutionError('文件路径必须是字符串。', 'invalid_arguments');
  }

  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    if (allowEmpty) return '';
    throw new ToolExecutionError('文件路径不能为空。', 'invalid_arguments');
  }

  if (
    trimmed.includes('\0') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\') ||
    trimmed.startsWith('~') ||
    /^[a-zA-Z]:/.test(trimmed)
  ) {
    throw new ToolExecutionError(
      `非法工作区路径「${trimmed}」：禁止绝对路径、盘符、主目录前缀或空字节。`,
      'invalid_arguments',
    );
  }

  const rawSegments = trimmed.replace(/\\/g, '/').split('/');
  const cleanSegments: string[] = [];
  for (const seg of rawSegments) {
    if (seg === '' || seg === '.') {
      continue;
    }
    if (seg === '..') {
      throw new ToolExecutionError(
        `非法工作区路径「${trimmed}」：禁止包含 ".." 路径穿越段。`,
        'invalid_arguments',
      );
    }
    cleanSegments.push(seg);
  }

  const normalized = cleanSegments.join('/');
  if (normalized.length === 0) {
    if (allowEmpty) return '';
    throw new ToolExecutionError('文件路径不能为空。', 'invalid_arguments');
  }
  return normalized;
}

interface PatchHunkLine {
  kind: 'context' | 'remove' | 'add';
  text: string;
}

interface PatchHunk {
  oldStart?: number;
  oldCount?: number;
  newStart?: number;
  newCount?: number;
  anchor?: string;
  anchorToEnd?: boolean;
  lines: PatchHunkLine[];
}

type ParsedFileOp =
  | { kind: 'add'; path: string; content: string; linesAdded: number }
  | { kind: 'delete'; path: string }
  | { kind: 'update'; path: string; moveTo?: string; hunks: PatchHunk[] };

const UNIFIED_HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(?:\s*(.*))?$/;

function splitNormalizedLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

function stripDiffPathPrefix(raw: string): string {
  const cleaned = raw.trim().replace(/^"(.*)"$/, '$1').split('\t')[0]?.trim() ?? '';
  if (cleaned === '/dev/null') return '/dev/null';
  if (cleaned.startsWith('a/') || cleaned.startsWith('b/')) {
    return cleaned.slice(2);
  }
  return cleaned;
}

function parseHunkHeader(line: string): PatchHunk {
  const unified = UNIFIED_HUNK_HEADER_RE.exec(line);
  if (unified) {
    return {
      oldStart: Number(unified[1]),
      oldCount: unified[2] !== undefined ? Number(unified[2]) : 1,
      newStart: Number(unified[3]),
      newCount: unified[4] !== undefined ? Number(unified[4]) : 1,
      anchor: unified[5]?.trim() || undefined,
      lines: [],
    };
  }
  const rest = line.slice(2).trim();
  return {
    anchor: rest.length > 0 ? rest : undefined,
    lines: [],
  };
}

function parseV4APatch(lines: readonly string[]): ParsedFileOp[] {
  const ops: ParsedFileOp[] = [];
  let i = 0;

  while (i < lines.length && lines[i]!.trim() !== '*** Begin Patch') {
    i += 1;
  }
  if (i >= lines.length) {
    throw new ToolExecutionError('补丁缺少 *** Begin Patch 标记。', 'invalid_arguments');
  }
  i += 1;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '*** End Patch') {
      break;
    }
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    if (line.startsWith('*** Add File: ')) {
      const targetPath = validateWorkspaceRelativePath(line.slice('*** Add File: '.length));
      i += 1;
      const addedLines: string[] = [];
      while (
        i < lines.length &&
        !lines[i]!.startsWith('*** ')
      ) {
        const current = lines[i]!;
        if (current.startsWith('+')) {
          addedLines.push(current.slice(1));
        } else if (current === '\\ No newline at end of file') {
          // ignore marker
        } else {
          throw new ToolExecutionError(
            `新增文件「${targetPath}」补丁行必须以 "+" 开头：${current}`,
            'invalid_arguments',
          );
        }
        i += 1;
      }
      ops.push({
        kind: 'add',
        path: targetPath,
        content: addedLines.join('\n'),
        linesAdded: addedLines.length,
      });
      continue;
    }

    if (line.startsWith('*** Delete File: ')) {
      const targetPath = validateWorkspaceRelativePath(line.slice('*** Delete File: '.length));
      i += 1;
      ops.push({ kind: 'delete', path: targetPath });
      continue;
    }

    if (line.startsWith('*** Update File: ')) {
      const targetPath = validateWorkspaceRelativePath(line.slice('*** Update File: '.length));
      i += 1;
      let moveTo: string | undefined;
      if (i < lines.length && lines[i]!.startsWith('*** Move to: ')) {
        moveTo = validateWorkspaceRelativePath(lines[i]!.slice('*** Move to: '.length));
        i += 1;
      }
      const hunks: PatchHunk[] = [];
      let currentHunk: PatchHunk | null = null;

      while (i < lines.length) {
        const current = lines[i]!;
        if (current.trim() === '*** End of File') {
          if (currentHunk) {
            currentHunk.anchorToEnd = true;
          }
          i += 1;
          continue;
        }
        if (current.startsWith('*** ')) {
          break;
        }
        if (current.startsWith('@@')) {
          currentHunk = parseHunkHeader(current);
          hunks.push(currentHunk);
          i += 1;
          continue;
        }
        if (current === '\\ No newline at end of file') {
          i += 1;
          continue;
        }
        if (!currentHunk) {
          currentHunk = { lines: [] };
          hunks.push(currentHunk);
        }
        if (current.startsWith(' ')) {
          currentHunk.lines.push({ kind: 'context', text: current.slice(1) });
        } else if (current.startsWith('-')) {
          currentHunk.lines.push({ kind: 'remove', text: current.slice(1) });
        } else if (current.startsWith('+')) {
          currentHunk.lines.push({ kind: 'add', text: current.slice(1) });
        } else if (current === '') {
          // 某些生成器会省略空上下文行的前导空格
          currentHunk.lines.push({ kind: 'context', text: '' });
        } else {
          throw new ToolExecutionError(
            `更新文件「${targetPath}」遇到无法识别的补丁行：${current}`,
            'invalid_arguments',
          );
        }
        i += 1;
      }

      if (hunks.length === 0 && !moveTo) {
        throw new ToolExecutionError(
          `更新文件「${targetPath}」未包含任何变更 hunk。`,
          'invalid_arguments',
        );
      }
      ops.push({ kind: 'update', path: targetPath, moveTo, hunks });
      continue;
    }

    throw new ToolExecutionError(`无法识别的补丁指令：${line}`, 'invalid_arguments');
  }

  return ops;
}

function parseUnifiedDiff(lines: readonly string[]): ParsedFileOp[] {
  const ops: ParsedFileOp[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (
      line.startsWith('diff --git ') ||
      line.startsWith('index ') ||
      line.startsWith('new file mode ') ||
      line.startsWith('deleted file mode ') ||
      line.startsWith('old mode ') ||
      line.startsWith('new mode ') ||
      line.trim() === ''
    ) {
      i += 1;
      continue;
    }

    if (line.startsWith('--- ')) {
      const oldRaw = stripDiffPathPrefix(line.slice(4));
      i += 1;
      if (i >= lines.length || !lines[i]!.startsWith('+++ ')) {
        throw new ToolExecutionError('Unified diff 缺少对应的 +++ 文件头。', 'invalid_arguments');
      }
      const newRaw = stripDiffPathPrefix(lines[i]!.slice(4));
      i += 1;

      const hunks: PatchHunk[] = [];
      let currentHunk: PatchHunk | null = null;

      while (i < lines.length) {
        const current = lines[i]!;
        if (current.startsWith('diff --git ') || current.startsWith('--- ')) {
          break;
        }
        if (current.startsWith('@@')) {
          currentHunk = parseHunkHeader(current);
          hunks.push(currentHunk);
          i += 1;
          continue;
        }
        if (current === '\\ No newline at end of file') {
          i += 1;
          continue;
        }
        if (!currentHunk) {
          if (current.trim() === '') {
            i += 1;
            continue;
          }
          break;
        }
        if (current.startsWith(' ')) {
          currentHunk.lines.push({ kind: 'context', text: current.slice(1) });
        } else if (current.startsWith('-')) {
          currentHunk.lines.push({ kind: 'remove', text: current.slice(1) });
        } else if (current.startsWith('+')) {
          currentHunk.lines.push({ kind: 'add', text: current.slice(1) });
        } else if (current === '' && i === lines.length - 1) {
          // 补丁文本末尾的换行
          i += 1;
          break;
        } else {
          break;
        }
        i += 1;
      }

      if (oldRaw === '/dev/null') {
        const targetPath = validateWorkspaceRelativePath(newRaw);
        const addedLines: string[] = [];
        for (const h of hunks) {
          for (const l of h.lines) {
            if (l.kind === 'add') addedLines.push(l.text);
          }
        }
        ops.push({
          kind: 'add',
          path: targetPath,
          content: addedLines.join('\n'),
          linesAdded: addedLines.length,
        });
      } else if (newRaw === '/dev/null') {
        const targetPath = validateWorkspaceRelativePath(oldRaw);
        ops.push({ kind: 'delete', path: targetPath });
      } else {
        const oldPath = validateWorkspaceRelativePath(oldRaw);
        const newPath = validateWorkspaceRelativePath(newRaw);
        if (hunks.length === 0) {
          throw new ToolExecutionError(
            `文件「${oldPath}」未包含任何有效 @@ hunk。`,
            'invalid_arguments',
          );
        }
        ops.push({
          kind: 'update',
          path: oldPath,
          moveTo: newPath !== oldPath ? newPath : undefined,
          hunks,
        });
      }
      continue;
    }

    i += 1;
  }

  return ops;
}

function parseSingleFileHunks(targetPath: string, lines: readonly string[]): ParsedFileOp[] {
  const safePath = validateWorkspaceRelativePath(targetPath);
  const hunks: PatchHunk[] = [];
  let currentHunk: PatchHunk | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const current = lines[i]!;
    if (current.startsWith('@@')) {
      currentHunk = parseHunkHeader(current);
      hunks.push(currentHunk);
      continue;
    }
    if (current === '\\ No newline at end of file') {
      continue;
    }
    if (!currentHunk) {
      if (current.trim() === '') continue;
      throw new ToolExecutionError(
        `单文件补丁缺少 @@ hunk 标记：${current}`,
        'invalid_arguments',
      );
    }
    if (current.startsWith(' ')) {
      currentHunk.lines.push({ kind: 'context', text: current.slice(1) });
    } else if (current.startsWith('-')) {
      currentHunk.lines.push({ kind: 'remove', text: current.slice(1) });
    } else if (current.startsWith('+')) {
      currentHunk.lines.push({ kind: 'add', text: current.slice(1) });
    } else if (current === '' && i === lines.length - 1) {
      break;
    } else if (current === '') {
      currentHunk.lines.push({ kind: 'context', text: '' });
    } else {
      throw new ToolExecutionError(
        `单文件补丁包含无法识别的行：${current}`,
        'invalid_arguments',
      );
    }
  }

  if (hunks.length === 0) {
    throw new ToolExecutionError('单文件补丁未包含任何 @@ hunk。', 'invalid_arguments');
  }
  return [{ kind: 'update', path: safePath, hunks }];
}

function matchesAt(fileLines: readonly string[], startIdx: number, expected: readonly string[]): boolean {
  if (startIdx < 0 || startIdx + expected.length > fileLines.length) {
    return false;
  }
  for (let j = 0; j < expected.length; j += 1) {
    if (fileLines[startIdx + j] !== expected[j]) {
      return false;
    }
  }
  return true;
}

function findHunkStartIndex(
  fileLines: readonly string[],
  expected: readonly string[],
  hunk: PatchHunk,
  cursor: number,
  lineDelta: number,
): number {
  if (expected.length === 0) {
    if (hunk.anchorToEnd) {
      return fileLines.length;
    }
    if (typeof hunk.oldStart === 'number') {
      const target = Math.max(0, Math.min(fileLines.length, hunk.oldStart - 1 + lineDelta));
      return target;
    }
    return Math.min(cursor, fileLines.length);
  }

  if (hunk.anchorToEnd) {
    const endStart = fileLines.length - expected.length;
    if (matchesAt(fileLines, endStart, expected)) {
      return endStart;
    }
  }

  // 1. 优先尝试带偏移的精确行号位置
  if (typeof hunk.oldStart === 'number' && hunk.oldStart > 0) {
    const hinted = hunk.oldStart - 1 + lineDelta;
    if (matchesAt(fileLines, hinted, expected)) {
      return hinted;
    }
    // 就近搜索（先向后与向前交错）
    const maxOffset = Math.max(hinted, fileLines.length - hinted);
    for (let dist = 1; dist <= maxOffset; dist += 1) {
      if (hinted + dist >= cursor && matchesAt(fileLines, hinted + dist, expected)) {
        return hinted + dist;
      }
      if (hinted - dist >= cursor && matchesAt(fileLines, hinted - dist, expected)) {
        return hinted - dist;
      }
    }
  }

  // 2. 若带 @@ anchor 提示，先从 anchor 匹配行之后查找
  if (hunk.anchor) {
    for (let idx = cursor; idx < fileLines.length; idx += 1) {
      if (fileLines[idx]!.includes(hunk.anchor)) {
        for (let pos = idx; pos <= fileLines.length - expected.length; pos += 1) {
          if (matchesAt(fileLines, pos, expected)) {
            return pos;
          }
        }
      }
    }
  }

  // 3. 从当前 cursor 顺序查找
  for (let pos = cursor; pos <= fileLines.length - expected.length; pos += 1) {
    if (matchesAt(fileLines, pos, expected)) {
      return pos;
    }
  }

  // 4. 兜底从文件头扫描（适配乱序 hunk）
  for (let pos = 0; pos < Math.min(cursor, fileLines.length - expected.length + 1); pos += 1) {
    if (matchesAt(fileLines, pos, expected)) {
      return pos;
    }
  }

  return -1;
}

function applyHunksToContent(
  filePath: string,
  originalContent: string,
  hunks: readonly PatchHunk[],
): { content: string; linesAdded: number; linesRemoved: number } {
  const eol = originalContent.includes('\r\n') ? '\r\n' : '\n';
  const hadTrailingNewline = originalContent.endsWith('\n') || originalContent.endsWith('\r\n');
  const normalized = originalContent.replace(/\r\n/g, '\n');
  const rawSplit = normalized.length === 0 ? [] : normalized.split('\n');
  const fileLines = hadTrailingNewline && rawSplit.length > 0 && rawSplit[rawSplit.length - 1] === ''
    ? rawSplit.slice(0, -1)
    : rawSplit;

  let working = [...fileLines];
  let cursor = 0;
  let lineDelta = 0;
  let linesAdded = 0;
  let linesRemoved = 0;

  for (let hIdx = 0; hIdx < hunks.length; hIdx += 1) {
    const hunk = hunks[hIdx]!;
    const expected = hunk.lines
      .filter((l) => l.kind === 'context' || l.kind === 'remove')
      .map((l) => l.text);
    const replacement = hunk.lines
      .filter((l) => l.kind === 'context' || l.kind === 'add')
      .map((l) => l.text);

    const startIdx = findHunkStartIndex(working, expected, hunk, cursor, lineDelta);
    if (startIdx < 0) {
      throw new ToolExecutionError(
        `补丁校验失败：文件「${filePath}」第 ${hIdx + 1} 个 hunk 无法匹配上下文，已中止且未写入任何文件。`,
        'invalid_arguments',
      );
    }

    working.splice(startIdx, expected.length, ...replacement);
    cursor = startIdx + replacement.length;
    lineDelta += replacement.length - expected.length;

    for (const l of hunk.lines) {
      if (l.kind === 'add') linesAdded += 1;
      if (l.kind === 'remove') linesRemoved += 1;
    }
  }

  let nextContent = working.join(eol);
  if (hadTrailingNewline && working.length > 0) {
    nextContent += eol;
  }
  return { content: nextContent, linesAdded, linesRemoved };
}

/**
 * 原子化应用沙盒补丁：先在内存中校验所有 hunk，任何一处不匹配即抛错且不落盘。
 * 支持 Codex V4A、标准 Unified Diff 以及单文件 `{ path, patch }` 补丁。
 */
export async function applySandboxPatch(
  input: { patch: string; path?: string },
  io: PatchFileIO,
): Promise<ApplyPatchSummary> {
  if (!input || typeof input.patch !== 'string' || input.patch.trim().length === 0) {
    throw new ToolExecutionError('apply_patch 必须提供非空 patch 文本。', 'invalid_arguments');
  }

  const lines = splitNormalizedLines(input.patch);
  let ops: ParsedFileOp[];

  if (lines.some((l) => l.trim() === '*** Begin Patch')) {
    ops = parseV4APatch(lines);
  } else if (lines.some((l) => l.startsWith('--- ')) && lines.some((l) => l.startsWith('+++ '))) {
    ops = parseUnifiedDiff(lines);
  } else if (typeof input.path === 'string' && input.path.trim().length > 0) {
    ops = parseSingleFileHunks(input.path, lines);
  } else {
    throw new ToolExecutionError(
      '无法识别的补丁格式：请使用 Codex V4A（*** Begin Patch）、标准 Unified Diff（---/+++），或同时传入 path 与 @@ hunk。',
      'invalid_arguments',
    );
  }

  if (ops.length === 0) {
    throw new ToolExecutionError('补丁未包含任何文件变更操作。', 'invalid_arguments');
  }

  // 阶段一：在内存中完整校验并演算所有文件变更，绝不提前写入
  const stagedWrites = new Map<string, string>();
  const stagedDeletes = new Set<string>();
  const modifiedFiles: string[] = [];
  const addedFiles: string[] = [];
  const deletedFiles: string[] = [];
  let linesAdded = 0;
  let linesRemoved = 0;

  const readCurrentContent = async (filePath: string): Promise<string> => {
    if (stagedDeletes.has(filePath)) {
      throw new ToolExecutionError(`文件「${filePath}」已被前面的补丁操作删除。`, 'invalid_arguments');
    }
    if (stagedWrites.has(filePath)) {
      return stagedWrites.get(filePath)!;
    }
    try {
      return await io.readFile(filePath);
    } catch (error) {
      const detail = error instanceof Error ? error.message : '读取失败';
      throw new ToolExecutionError(`无法读取待修补文件「${filePath}」：${detail}`, 'invalid_arguments');
    }
  };

  for (const op of ops) {
    if (op.kind === 'add') {
      stagedDeletes.delete(op.path);
      stagedWrites.set(op.path, op.content);
      if (!addedFiles.includes(op.path)) {
        addedFiles.push(op.path);
      }
      linesAdded += op.linesAdded;
      continue;
    }

    if (op.kind === 'delete') {
      const existing = await readCurrentContent(op.path);
      const removedCount = existing.length === 0 ? 0 : splitNormalizedLines(existing).length;
      stagedWrites.delete(op.path);
      stagedDeletes.add(op.path);
      if (!deletedFiles.includes(op.path)) {
        deletedFiles.push(op.path);
      }
      linesRemoved += removedCount;
      continue;
    }

    const original = await readCurrentContent(op.path);
    const applied =
      op.hunks.length > 0
        ? applyHunksToContent(op.path, original, op.hunks)
        : { content: original, linesAdded: 0, linesRemoved: 0 };

    const destPath = op.moveTo ?? op.path;
    if (op.moveTo && op.moveTo !== op.path) {
      stagedWrites.delete(op.path);
      stagedDeletes.add(op.path);
      if (!deletedFiles.includes(op.path)) {
        deletedFiles.push(op.path);
      }
    }
    stagedDeletes.delete(destPath);
    stagedWrites.set(destPath, applied.content);
    if (!modifiedFiles.includes(destPath)) {
      modifiedFiles.push(destPath);
    }
    linesAdded += applied.linesAdded;
    linesRemoved += applied.linesRemoved;
  }

  // 阶段二：全部校验通过后再原子提交 IO
  for (const [filePath, content] of stagedWrites.entries()) {
    await io.writeFile(filePath, content);
  }
  for (const filePath of stagedDeletes.values()) {
    await io.deleteFile(filePath);
  }

  return {
    modifiedFiles,
    addedFiles,
    deletedFiles,
    linesAdded,
    linesRemoved,
  };
}
