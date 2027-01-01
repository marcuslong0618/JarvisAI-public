import * as FileSystem from 'expo-file-system/legacy';
import { cleanAttachmentFileName, MAX_DOC_CHARS, type ChatAttachment } from './types';

/**
 * JMM-01：本地文档解析器。
 *
 * - 纯文本 / 代码 / Markdown / JSON / CSV 直接本地 UTF-8 读取并按 MAX_DOC_CHARS 截断；
 * - PDF 在手机端无原生解析库时不崩溃，保留元信息并给出清晰中文提示。
 */

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'csv',
  'py',
  'ts',
  'tsx',
  'js',
  'jsx',
  'yml',
  'yaml',
  'log',
  'sh',
  'bash',
  'zsh',
  'html',
  'htm',
  'css',
  'scss',
  'sql',
  'kt',
  'kts',
  'java',
  'go',
  'rs',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'php',
  'rb',
  'swift',
  'dart',
  'vue',
  'svelte',
  'toml',
  'ini',
  'cfg',
  'xml',
  'svg',
  'patch',
  'diff',
]);

function extensionOf(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx < 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

export function isSupportedDocumentFile(fileName: string, mimeType?: string): boolean {
  const ext = extensionOf(fileName);
  if (TEXT_EXTENSIONS.has(ext) || ext === 'pdf') return true;
  if (mimeType && (mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'application/pdf')) {
    return true;
  }
  return false;
}

export async function parseDocumentAttachment(doc: ChatAttachment): Promise<ChatAttachment> {
  doc = { ...doc, name: cleanAttachmentFileName(doc.name) };
  const ext = extensionOf(doc.name);
  const isPdf = ext === 'pdf' || doc.mimeType === 'application/pdf';

  if (isPdf) {
    return {
      ...doc,
      extractedText: '',
      truncated: false,
      parseNotice: '手机端暂不支持本地 PDF 正文解析，已附带文件元信息。如需全文解析可转为 .txt/.md 或在电脑端处理。',
    };
  }

  try {
    const raw = await FileSystem.readAsStringAsync(doc.localUri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    const truncated = raw.length > MAX_DOC_CHARS;
    const extractedText = truncated ? raw.slice(0, MAX_DOC_CHARS) : raw;
    return {
      ...doc,
      extractedText,
      truncated,
    };
  } catch {
    return {
      ...doc,
      extractedText: '',
      truncated: false,
      parseNotice: '文档读取失败，请确认文件为 UTF-8 编码文本。',
    };
  }
}

export async function readImageAsBase64(localUri: string): Promise<string> {
  return FileSystem.readAsStringAsync(localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}
