/**
 * Redacts credentials before they reach logs or user-visible error messages.
 * Keep this module dependency-free and side-effect-free.
 */

export const REDACTED = '[REDACTED]';
export const UN_SERIALIZABLE = '[Unserializable]';
export const CIRCULAR = '[Circular]';

const SENSITIVE_KEY_NAMES = new Set([
  'apikey',
  'authorization',
  'auth',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'token',
  'secret',
  'secretkey',
  'privkey',
  'privatekey',
  'signingkey',
  'encryptionkey',
  'clientsecret',
  'password',
  'passwd',
  'pwd',
  'passwordhash',
  'credential',
  'credentials',
]);

const COUNTER_SUFFIXES = new Set([
  'count',
  'counts',
  'length',
  'size',
  'total',
  'number',
  'num',
]);

const ASSIGNMENT_PATTERN =
  /(^|[^A-Za-z0-9_$])(["']?)([A-Za-z_$][A-Za-z0-9_$-]*)\2\s*[:=]\s*(?:(?:Bearer|Basic|Token)\s+)?("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[^\n,;{}]+)/gi;

const PEM_PRIVATE_KEY_BLOCK =
  /-----BEGIN ([A-Z0-9 ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g;

function tokenizeKey(key: string): string[] {
  const separated = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');

  return separated
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

/**
 * Match complete identifier tokens, not substrings. This recognizes
 * camelCase, snake_case, and kebab-case while leaving words such as
 * `monkey`, `keyboard`, `keynote`, and `secretary` untouched.
 */
export function isSensitiveKey(key: string): boolean {
  const tokens = tokenizeKey(key);
  if (tokens.length === 0) {
    return false;
  }

  const lastPart = tokens[tokens.length - 1];
  if (lastPart !== undefined && COUNTER_SUFFIXES.has(lastPart)) {
    return false;
  }

  const joined = tokens.join('');
  if (SENSITIVE_KEY_NAMES.has(joined)) {
    return true;
  }

  const has = (token: string): boolean => tokens.includes(token);
  if (has('secret') || has('password') || has('passwd') || has('pwd')) {
    return true;
  }
  if (has('credential') || has('credentials')) {
    return true;
  }
  if (has('authorization') || has('auth')) {
    return true;
  }
  if (has('token')) {
    return true;
  }

  return (
    has('key') &&
    (has('api') ||
      has('private') ||
      has('priv') ||
      has('signing') ||
      has('encryption'))
  );
}

function redactPem(input: string): string {
  return input.replace(PEM_PRIVATE_KEY_BLOCK, `${REDACTED} PEM private key`);
}

/**
 * Redacts credential-shaped strings while preserving unrelated text.
 */
export function redact(input: string): string {
  const pemRedacted = redactPem(input);

  return pemRedacted
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{16,}\b/g, 'gh*_***')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{16,}\b/g, 'github_pat_***')
    .replace(/https?:\/\/[^:\s/@]+:[^@\s/]+@/gi, 'https://[REDACTED]@')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer ***')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '***')
    .replace(
      ASSIGNMENT_PATTERN,
      (match, boundary: string, quote: string, key: string) => {
        if (!isSensitiveKey(key)) {
          return match;
        }
        return `${boundary}${quote}${key}${quote}=${REDACTED}`;
      },
    );
}

/**
 * Replaces any exact non-empty secret substrings (length >= 6) with `REDACTED`
 * and then runs `redact(...)` for pattern-based scrubbing.
 */
export function scrubExactSecrets(
  text: string,
  secrets: readonly (string | null | undefined)[],
): string {
  const candidates = new Set<string>();
  for (const item of secrets) {
    if (typeof item !== 'string') continue;
    if (item.length >= 6) {
      candidates.add(item);
    }
    const trimmed = item.trim();
    if (trimmed.length >= 6) {
      candidates.add(trimmed);
    }
  }

  let output = text;
  const sorted = Array.from(candidates).sort((a, b) => b.length - a.length);
  for (const secret of sorted) {
    if (output.includes(secret)) {
      output = output.split(secret).join(REDACTED);
    }
  }
  return redact(output);
}

function redactValueInternal(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') {
    return redact(value);
  }

  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'symbol') {
    return '[Symbol]';
  }

  if (typeof value === 'function') {
    return '[Function]';
  }

  if (typeof value !== 'object') {
    return value;
  }

  let addedToSeen = false;
  try {
    if (seen.has(value)) {
      return CIRCULAR;
    }
    seen.add(value);
    addedToSeen = true;

    // All reflective operations, including instanceof (which may trigger a
    // Proxy getPrototypeOf trap), are deliberately inside this guarded scope.
    if (value instanceof Date) {
      return Date.prototype.toISOString.call(value);
    }

    if (value instanceof String) {
      return redact(String.prototype.valueOf.call(value));
    }

    if (value instanceof Number) {
      return Number.prototype.valueOf.call(value);
    }

    if (value instanceof Boolean) {
      return Boolean.prototype.valueOf.call(value);
    }

    if (value instanceof Error) {
      const safeError: Record<string, unknown> = {};
      safeError.name = redactValueInternal(Reflect.get(value, 'name'), seen);
      safeError.message = redactValueInternal(
        Reflect.get(value, 'message'),
        seen,
      );

      const causeDescriptor = Reflect.getOwnPropertyDescriptor(value, 'cause');
      if (causeDescriptor !== undefined) {
        safeError.cause = redactValueInternal(Reflect.get(value, 'cause'), seen);
      }
      return safeError;
    }

    if (Array.isArray(value)) {
      return Array.prototype.map.call(value, (item: unknown) =>
        redactValueInternal(item, seen),
      ) as unknown[];
    }

    if (value instanceof Map || value instanceof Set) {
      return value instanceof Map ? '[Map]' : '[Set]';
    }

    if (value instanceof RegExp) {
      return '[RegExp]';
    }

    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      return '[Binary]';
    }

    const output: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') {
        continue;
      }

      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !descriptor.enumerable) {
        continue;
      }

      const child = isSensitiveKey(key)
        ? REDACTED
        : redactValueInternal(Reflect.get(value, key), seen);
      Object.defineProperty(output, key, {
        configurable: true,
        enumerable: true,
        value: child,
        writable: true,
      });
    }

    return output;
  } catch {
    // The original object is never serialized or returned on inspection error.
    return UN_SERIALIZABLE;
  } finally {
    if (addedToSeen) {
      seen.delete(value);
    }
  }
}

/**
 * Recursively redacts objects and arrays. Untrusted object inspection failures
 * return a safe marker; normal application errors are not suppressed globally.
 */
export function redactValue(value: unknown): unknown {
  return redactValueInternal(value, new WeakSet<object>());
}
