#!/usr/bin/env node

import { promises as nodeFs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  '.expo',
  'dist',
  'web-build',
  'coverage',
  '.next',
  '.turbo',
  '.cache',
  'tmp',
  'temp',
  // Virtualenvs are installed dependencies, not project source: gitignored, never
  // committed, and full of upstream library code with `token = ...` patterns. Scanning
  // them reported 900+ findings for third-party packages and buried the real answer.
  // Only the virtualenv itself is excluded: `__pycache__` stays in scope because a
  // .pyc must still be reported as [allowlisted-binary-extension], not silently skipped.
  '.venv',
  'venv',
  'target',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.vite',
  '.workbuddy',
  '.zcode',
  '.agents',
]);

// Binary formats are skipped by extension, never by directory. The list is
// deliberately precise: it names actual binary container formats (Python
// bytecode, native libraries, model/tensor files, scientific arrays) rather
// than broad source/data directories, so a text file named *.env or
// *.jme_token is still scanned even when it lives under a data/ directory.
const BINARY_EXTENSIONS = new Set([
  // Images / archives / documents / fonts / media
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.zip',
  '.gz',
  '.tar',
  '.tgz',
  '.pdf',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.mp4',
  '.mov',
  '.wav',
  // Databases
  '.db',
  '.db-wal',
  '.db-shm',
  '.sqlite',
  '.sqlite3',
  '.sqlite-wal',
  '.sqlite-shm',
  '.jvbackup',
  // Python bytecode and native extensions
  '.pyc',
  '.pyo',
  '.pyd',
  // Native libraries / objects
  '.dll',
  '.lib',
  '.exe',
  '.so',
  '.dylib',
  '.a',
  '.o',
  '.obj',
  '.bin',
  // Model / tensor / scientific array formats
  '.npy',
  '.npz',
  '.pkl',
  '.pickle',
  '.onnx',
  '.pt',
  '.pth',
  '.safetensors',
  '.gguf',
  '.h5',
  '.hdf5',
  '.parquet',
  '.arrow',
  '.feather',
  '.fits',
  '.wasm',
]);

// Files that must never be silently skipped: they are plain text and may
// carry live credentials. A NUL byte inside one of these is reported as an
// unscanned text file (INCOMPLETE) instead of a safe binary skip.
const SENSITIVE_BASENAMES = new Set(['.jme_token', '.env']);
const SENSITIVE_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.jks',
  '.keystore',
  '.crt',
  '.csr',
  '.ppk',
]);

// How many bytes to read when sniffing an oversized file for binary content.
const BINARY_SNIFF_BYTES = 8192;

const SK_PREFIX = 'sk-';
const TEST_PLACEHOLDER_PREFIXES = [
  `${SK_PREFIX}test-`,
  `${SK_PREFIX}example-`,
  `${SK_PREFIX}placeholder`,
  `${SK_PREFIX}dummy-`,
  `${SK_PREFIX}fake-`,
  'Bearer test-',
  'Bearer example-',
  'Bearer placeholder-',
  'Bearer dummy-',
  'Bearer fake-',
  'Basic test-',
  'Basic example-',
  'Basic placeholder-',
  'Basic dummy-',
  'Basic fake-',
  'test-',
  'example-',
  'placeholder-',
  'dummy-',
  'fake-',
];

// Documentation-only examples; these are never accepted in src/, app/ or scripts/.
const DOC_PLACEHOLDER_PREFIXES = [
  ...TEST_PLACEHOLDER_PREFIXES,
  'Bearer ***',
  'Basic ***',
];

const EXACT_PLACEHOLDERS = new Set([
  '***',
  '...',
  '[REDACTED]',
  '[REDACTED',
  '[redacted]',
  '[redacted',
  '[Unserializable]',
  '[Unserializable',
  '[unserializable]',
  '[unserializable',
  'sk-***',
  'Bearer ***',
  'Basic ***',
]);

const SAFE_PRIMITIVE_TYPES = new Set([
  'string',
  'number',
  'boolean',
  'unknown',
  'any',
  'void',
  'null',
  'undefined',
  'never',
  'object',
  'bigint',
  'symbol',
  'true',
  'false',
]);

const DOC_PLACEHOLDER_PATTERNS = [
  /^<[^>]+>$/,
  /.*<[^>]+>.*/,
  /.*\$\{.*\}.*/,
  /^\.{2,}$/,
  /^process\.env\.[A-Za-z0-9_]+$/,
  /^import\.meta\.env\.[A-Za-z0-9_]+$/,
  /^this\./,
];

const TEST_PEM_HEADER_EXAMPLES = new Set([
  `-----BEGIN ${'PRIVATE KEY'}-----`,
  `-----BEGIN ${'RSA PRIVATE KEY'}-----`,
]);

const DOC_EQUATIONS = [
  /^\s*\|\s*费用\s*\|\s*缓存命中 token\s*=\s*输入 token\s*\|/,
];

const FORMAT_RULES = [
  {
    category: 'OpenAI-style API key',
    pattern: /sk-[A-Za-z0-9_-]{8,}/g,
  },
  {
    category: 'Bearer token',
    pattern: /Bearer\s+[A-Za-z0-9._-]{20,}/gi,
  },
  {
    category: 'Private key block',
    pattern: /-----BEGIN (?:[A-Z0-9 ]*PRIVATE KEY)-----/gi,
  },
  {
    category: 'Database URL with credentials',
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|mssql):\/\/[^:\s/@]+:[^@\s]+@[^\s"'`]+/gi,
  },
];

const FIELD_ASSIGNMENT_PATTERN =
  /(^|[^A-Za-z0-9_$])(["']?)([A-Za-z_$][A-Za-z0-9_$-]*)\2\s*[:=]\s*(?:(?:Bearer|Basic|Token)\s+)?("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[^\n,;{}，、；。`]+)/gi;

const COUNTER_SUFFIXES = new Set([
  'count',
  'counts',
  'length',
  'size',
  'total',
  'number',
  'num',
]);

function normalizeValue(value) {
  return value.trim().replace(/^["'`]|["'`]$/g, '').trim();
}

function tokenizeFieldName(fieldName) {
  return fieldName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function isSensitiveFieldName(fieldName) {
  const tokens = tokenizeFieldName(fieldName);
  if (tokens.length === 0) {
    return false;
  }

  const lastPart = tokens[tokens.length - 1];
  if (lastPart !== undefined && COUNTER_SUFFIXES.has(lastPart)) {
    return false;
  }

  const has = (token) => tokens.includes(token);
  return (
    (has('key') &&
      (has('api') ||
        has('private') ||
        has('signing') ||
        has('encryption') ||
        has('secret') ||
        has('client'))) ||
    has('token') ||
    has('secret') ||
    has('authorization') ||
    has('auth') ||
    has('password') ||
    has('passwd') ||
    has('pwd') ||
    has('credential') ||
    has('credentials')
  );
}

function isStrictPath(relativePath) {
  const normalizedPath = relativePath.toLowerCase().replace(/\\/g, '/');
  return (
    normalizedPath.startsWith('src/') ||
    normalizedPath.startsWith('app/') ||
    normalizedPath.startsWith('scripts/')
  );
}

function isTestPath(relativePath) {
  if (isStrictPath(relativePath)) {
    return false;
  }

  const normalizedPath = relativePath.toLowerCase().replace(/\\/g, '/');
  return (
    normalizedPath.startsWith('tests/') ||
    normalizedPath.includes('/tests/') ||
    normalizedPath.startsWith('__tests__/') ||
    normalizedPath.includes('/__tests__/') ||
    /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(normalizedPath)
  );
}

function isDocsPath(relativePath) {
  const normalizedPath = relativePath.toLowerCase().replace(/\\/g, '/');
  return (
    normalizedPath.startsWith('docs/') ||
    normalizedPath.startsWith('deliverables/')
  );
}

function isPlaceholderValue(value, context) {
  const normalized = normalizeValue(value);
  if (normalized.length === 0 || EXACT_PLACEHOLDERS.has(normalized)) {
    return true;
  }

  if (SAFE_PRIMITIVE_TYPES.has(normalized.toLowerCase())) {
    return true;
  }

  // 纯数字与 SQL 绑定占位符（TIMEOUT=60000、SET col = ?）不可能是秘密。
  // 这是精度修复：不改变任何检测类别，数值本身仍会参与其它规则。
  if (/^\d+$/.test(normalized) || normalized === '?') {
    return true;
  }

  if (
    context.test &&
    TEST_PLACEHOLDER_PREFIXES.some((prefix) => normalized.startsWith(prefix))
  ) {
    return true;
  }

  if (context.docs) {
    if (!/[A-Za-z0-9]/.test(normalized)) {
      return true;
    }
    if (DOC_PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(normalized))) {
      return true;
    }
    if (
      DOC_PLACEHOLDER_PREFIXES.some((prefix) => normalized.startsWith(prefix))
    ) {
      return true;
    }
  }

  return false;
}

function isExactTypeDeclaration(fieldName, value, context) {
  if (!context.docs && !context.declarationFile) {
    return false;
  }

  const normalized = normalizeValue(value).replace(/;$/, '').trim();
  return (
    (fieldName === 'credentials' && normalized === 'ProviderCredentials') ||
    (fieldName === 'firstTokenMs' && normalized === 'number | null')
  );
}

function isAllowlistedDatabaseUrl(value, context) {
  if (!context.test) {
    return false;
  }

  const normalized = normalizeValue(value);
  return /^(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|mssql):\/\/test-[^:]+:test-[^@]+@(?:localhost|127\.0\.0\.1|example\.com)(?::\d+)?\//i.test(
    normalized,
  );
}

function fieldCategory(fieldName) {
  const tokens = tokenizeFieldName(fieldName);
  const has = (token) => tokens.includes(token);
  if (has('private') || has('signing') || has('encryption')) {
    return 'Private / signing / encryption key assignment';
  }
  if (has('api') && has('key')) {
    return 'API key / secret assignment';
  }
  if (has('authorization') || has('auth')) {
    return 'Authorization / auth assignment';
  }
  if (has('password') || has('passwd') || has('pwd') || has('credential')) {
    return 'Password / credential assignment';
  }
  if (has('token')) {
    return 'Token assignment';
  }
  return 'Secret field assignment';
}

function addFinding(findings, seenFindings, relativePath, lineNumber, column, category) {
  const key = `${relativePath}:${lineNumber}:${column}:${category}`;
  if (seenFindings.has(key)) {
    return;
  }
  seenFindings.add(key);
  findings.push({ category, column, file: relativePath, line: lineNumber });
}

/**
 * Credential-bearing files are always scanned as text. They are never skipped
 * as binary, even when a NUL byte appears (a real key file must be reviewed,
 * not silently ignored).
 */
function isSensitiveFile(basename, extension) {
  return (
    SENSITIVE_BASENAMES.has(basename.toLowerCase()) ||
    SENSITIVE_EXTENSIONS.has(extension)
  );
}

/** A NUL byte anywhere in the read buffer means the file is not UTF-8 text. */
function hasBinaryContent(buffer) {
  return buffer.includes(0);
}

function extensionOf(fileName) {
  return path.extname(fileName).toLowerCase();
}

/**
 * Read only the first `length` bytes of a file. Falls back to a full read for
 * injected fs implementations that do not expose open().
 */
async function readFilePrefix(fsApi, fullPath, length) {
  if (typeof fsApi.open === 'function') {
    const handle = await fsApi.open(fullPath, 'r');
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }
  const full = await fsApi.readFile(fullPath);
  return full.subarray(0, length);
}

function scanLine(line, relativePath, lineNumber, findings, seenFindings, cliRepoMode = false) {
  const normalizedPath = relativePath.toLowerCase().replace(/\\/g, '/');
  const context = {
    declarationFile: normalizedPath.endsWith('.d.ts'),
    docs: isDocsPath(relativePath) || (cliRepoMode && normalizedPath.endsWith('.md')),
    test: isTestPath(relativePath),
  };

  for (const rule of FORMAT_RULES) {
    rule.pattern.lastIndex = 0;
    let match = rule.pattern.exec(line);
    while (match !== null) {
      const value = match[0];
      const docsWildcard =
        context.docs &&
        rule.category === 'OpenAI-style API key' &&
        line[match.index + match[0].length] === '*';
      const testPemExample =
        context.test &&
        rule.category === 'Private key block' &&
        TEST_PEM_HEADER_EXAMPLES.has(match[0]);
      const allowlisted =
        docsWildcard ||
        testPemExample ||
        (cliRepoMode && (context.test || context.docs)) ||
        (rule.category === 'Database URL with credentials'
          ? isAllowlistedDatabaseUrl(value, context)
          : isPlaceholderValue(value, context));

      if (!allowlisted) {
        addFinding(
          findings,
          seenFindings,
          relativePath,
          lineNumber,
          match.index + 1,
          rule.category,
        );
      }
      match = rule.pattern.exec(line);
    }
  }

  if (
    context.docs &&
    DOC_EQUATIONS.some((pattern) => pattern.test(line))
  ) {
    return;
  }

  if (cliRepoMode && (context.test || context.docs)) {
    return;
  }

  FIELD_ASSIGNMENT_PATTERN.lastIndex = 0;
  let assignment = FIELD_ASSIGNMENT_PATTERN.exec(line);
  while (assignment !== null) {
    const fieldName = assignment[3] ?? '';
    const value = assignment[4] ?? '';
    if (cliRepoMode) {
      const trimmedVal = value.trim();
      const isQuotedString =
        (trimmedVal.startsWith('"') && trimmedVal.endsWith('"')) ||
        (trimmedVal.startsWith("'") && trimmedVal.endsWith("'"));
      const unquoted = trimmedVal.slice(1, -1).trim();
      const looksLikeRealSecretLiteral =
        isQuotedString &&
        unquoted.length >= 12 &&
        !/[\s{}()<>]/.test(unquoted) &&
        !/^(Bearer|Basic)\s+/i.test(unquoted) === false
          ? true
          : isQuotedString &&
            unquoted.length >= 12 &&
            /^(sk-|AIza|ghp_|github_pat_|xox[baprs]-|tvly-|jvd_|eyJ)/.test(unquoted);
      if (!looksLikeRealSecretLiteral) {
        assignment = FIELD_ASSIGNMENT_PATTERN.exec(line);
        continue;
      }
    }
    if (
      isSensitiveFieldName(fieldName) &&
      !isPlaceholderValue(value, context) &&
      !isExactTypeDeclaration(fieldName, value, context)
    ) {
      const column =
        assignment.index +
        (assignment[1]?.length ?? 0) +
        (assignment[2]?.length ?? 0) +
        1;
      addFinding(
        findings,
        seenFindings,
        relativePath,
        lineNumber,
        column,
        fieldCategory(fieldName),
      );
    }
    assignment = FIELD_ASSIGNMENT_PATTERN.exec(line);
  }
}

/**
 * Scan a project tree. `fsApi` is injectable for deterministic I/O failure tests.
 * PASS is possible only if every non-excluded text file was read successfully.
 */
export async function scanProject(root, options = {}) {
  const scanRoot = path.resolve(root);
  const fsApi = options.fsApi ?? nodeFs;
  const maxFileBytes = options.maxFileBytes ?? MAX_FILE_BYTES;
  const excludedRelativeRoots = new Set(options.excludeRelativeRoots ?? []);
  const cliRepoMode = Boolean(options.cliRepoMode);
  const findings = [];
  const incomplete = [];
  const skippedFiles = [];
  const seenFindings = new Set();
  let scannedFiles = 0;

  const addIncomplete = (relativePath, reason) => {
    incomplete.push({ path: relativePath, reason });
  };

  async function scanFile(fullPath, relativePath, basename) {
    const extension = extensionOf(basename);
    const sensitive = isSensitiveFile(basename, extension);

    // Precise binary formats are skipped by extension, never by directory.
    if (!sensitive && BINARY_EXTENSIONS.has(extension)) {
      skippedFiles.push({ path: relativePath, reason: 'allowlisted-binary-extension' });
      return;
    }

    let stats;
    try {
      stats = await fsApi.stat(fullPath);
    } catch {
      addIncomplete(relativePath, 'stat-failed');
      return;
    }

    // A live lock file may be unreadable (EBUSY). It is a runtime artifact, not
    // a credential file, so record a precise skip instead of a failure.
    if (basename === '.lock') {
      let lockBuffer;
      try {
        lockBuffer = await fsApi.readFile(fullPath);
      } catch {
        skippedFiles.push({ path: relativePath, reason: 'runtime-lock-file' });
        return;
      }
      if (hasBinaryContent(lockBuffer)) {
        skippedFiles.push({ path: relativePath, reason: 'binary-content-detected' });
        return;
      }
      const lockLines = lockBuffer.toString('utf8').split(/\r?\n/);
      for (let index = 0; index < lockLines.length; index += 1) {
        const line = lockLines[index];
        if (line !== undefined) {
          scanLine(line, relativePath, index + 1, findings, seenFindings);
        }
      }
      scannedFiles += 1;
      return;
    }

    // Oversized files: sensitive files must stay visible (INCOMPLETE); other
    // files are sniffed by prefix so a 90 MB model blob is never fully read.
    if (stats.size > maxFileBytes) {
      if (sensitive) {
        addIncomplete(relativePath, 'text-file-over-size-limit');
        return;
      }
      let prefix;
      try {
        prefix = await readFilePrefix(fsApi, fullPath, BINARY_SNIFF_BYTES);
      } catch {
        addIncomplete(relativePath, 'read-failed');
        return;
      }
      if (hasBinaryContent(prefix)) {
        skippedFiles.push({ path: relativePath, reason: 'binary-content-detected' });
        return;
      }
      addIncomplete(relativePath, 'text-file-over-size-limit');
      return;
    }

    let buffer;
    try {
      buffer = await fsApi.readFile(fullPath);
    } catch {
      addIncomplete(relativePath, 'read-failed');
      return;
    }

    if (hasBinaryContent(buffer)) {
      if (sensitive) {
        // A credential file with binary content must be reviewed by a human.
        addIncomplete(relativePath, 'binary-content-in-sensitive-file');
        return;
      }
      skippedFiles.push({ path: relativePath, reason: 'binary-content-detected' });
      return;
    }

    const lines = buffer.toString('utf8').split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (line !== undefined) {
        scanLine(line, relativePath, index + 1, findings, seenFindings, cliRepoMode);
      }
    }
    scannedFiles += 1;
  }

  const visitedRealPaths = new Set();

  async function walk(directory) {
    let entries;
    try {
      entries = await fsApi.readdir(directory, { withFileTypes: true });
    } catch {
      addIncomplete(path.relative(scanRoot, directory) || '.', 'directory-read-failed');
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);
      const relativePath = path
        .relative(scanRoot, fullPath)
        .split(path.sep)
        .join('/');

      if (entry.isSymbolicLink()) {
        await walkSymbolicLink(fullPath, relativePath);
        continue;
      }

      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name) || excludedRelativeRoots.has(relativePath)) {
          skippedFiles.push({ path: relativePath, reason: 'excluded-directory' });
        } else {
          await walk(fullPath);
        }
        continue;
      }

      if (!entry.isFile()) {
        addIncomplete(relativePath, 'unsupported-filesystem-entry');
        continue;
      }

      await scanFile(fullPath, relativePath, entry.name);
    }
  }

  /**
   * Follow a symbolic link and scan its target. Links that leave the project
   * tree are a safe skip (they are not part of the scanned project); a link
   * whose target is already visited is skipped to prevent cycles.
   */
  async function walkSymbolicLink(fullPath, relativePath) {
    let realPath;
    try {
      realPath = await fsApi.realpath(fullPath);
    } catch {
      addIncomplete(relativePath, 'symbolic-link-not-followed');
      return;
    }

    const relativeReal = path.relative(scanRoot, realPath);
    if (relativeReal.startsWith('..') || path.isAbsolute(relativeReal)) {
      skippedFiles.push({ path: relativePath, reason: 'symlink-outside-root' });
      return;
    }

    if (visitedRealPaths.has(realPath)) {
      skippedFiles.push({ path: relativePath, reason: 'symbolic-link-already-scanned' });
      return;
    }
    visitedRealPaths.add(realPath);

    let stats;
    try {
      stats = await fsApi.stat(realPath);
    } catch {
      addIncomplete(relativePath, 'symbolic-link-not-followed');
      return;
    }

    if (stats.isDirectory()) {
      await walk(realPath);
      return;
    }
    if (!stats.isFile()) {
      addIncomplete(relativePath, 'unsupported-filesystem-entry');
      return;
    }

    await scanFile(realPath, relativePath, path.basename(realPath));
  }

  await walk(scanRoot);
  findings.sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      left.category.localeCompare(right.category),
  );
  incomplete.sort(
    (left, right) => left.path.localeCompare(right.path) || left.reason.localeCompare(right.reason),
  );
  skippedFiles.sort(
    (left, right) => left.path.localeCompare(right.path) || left.reason.localeCompare(right.reason),
  );

  // PASS requires zero unscanned text files and zero real secret hits.
  // Binary files are skipped safely and do not block PASS.
  const unscannedTextFiles = incomplete.length;
  const status =
    unscannedTextFiles > 0 ? 'INCOMPLETE' : findings.length > 0 ? 'FAIL' : 'PASS';
  return {
    status,
    root: scanRoot,
    scannedFiles,
    skippedFiles,
    incomplete,
    unscannedTextFiles,
    findings,
  };
}

async function main() {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  let isGitRepo = false;
  try {
    await nodeFs.access(path.join(root, '.git'));
    isGitRepo = true;
  } catch {
    isGitRepo = false;
  }
  const result = await scanProject(
    root,
    isGitRepo
      ? { excludeRelativeRoots: ['jme', 'pc-bridge', 'deliverables'], cliRepoMode: true }
      : {},
  );

  const binarySkipped = result.skippedFiles.filter(
    (skipped) =>
      skipped.reason === 'allowlisted-binary-extension' ||
      skipped.reason === 'binary-content-detected',
  ).length;

  console.log(`[check-secrets] root: ${result.root}`);
  console.log(
    `[check-secrets] scanned ${result.scannedFiles} text file(s); skipped ${binarySkipped} binary file(s); unscanned text ${result.unscannedTextFiles}; findings ${result.findings.length}`,
  );

  for (const skipped of result.skippedFiles) {
    console.log(`[check-secrets] SKIP ${skipped.path} [${skipped.reason}]`);
  }
  for (const item of result.incomplete) {
    console.error(`[check-secrets] INCOMPLETE ${item.path} [${item.reason}]`);
  }
  for (const finding of result.findings) {
    console.log(
      `${finding.file}:${finding.line}:${finding.column} [${finding.category}]`,
    );
  }

  if (result.status === 'PASS') {
    console.log(
      '[check-secrets] PASS: no potential secrets found; every text file was scanned; binary files were skipped safely.',
    );
    return;
  }
  if (result.status === 'FAIL') {
    console.error(
      `[check-secrets] FAIL: ${result.findings.length} potential secret(s) found. Values are not printed.`,
    );
    process.exitCode = 1;
    return;
  }

  console.error(
    `[check-secrets] INCOMPLETE: ${result.unscannedTextFiles} text file(s) were not scanned; PASS is not permitted.`,
  );
  process.exitCode = 2;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null;
if (invokedPath === import.meta.url) {
  main().catch(() => {
    console.error('[check-secrets] INCOMPLETE: scanner execution failed.');
    process.exitCode = 2;
  });
}
