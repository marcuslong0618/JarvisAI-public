import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { createId } from '@/utils/id';
import { isSupportedDocumentFile, parseDocumentAttachment } from './documentParser';
import {
  cleanAttachmentFileName,
  buildUniqueWorkspaceUploadPath,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_MESSAGE,
  validateAttachments,
  type ChatAttachment,
} from './types';
import {
  listWorkspaceFiles,
  listWorkspaceFilesV2,
  writeWorkspaceFile,
  writeWorkspaceFileV2,
} from '@/services/sandbox/sandboxBridge';
import { useSandboxStore } from '@/stores/sandboxStore';

/**
 * JMM-01：多模态附件采集器（拍照 / 相册 / 文档），100% Expo Go 兼容。
 */

export interface PickAttachmentResult {
  ok: boolean;
  cancelled?: boolean;
  attachments: ChatAttachment[];
  error?: string;
}

const ATTACHMENT_DIR_NAME = 'jarvis-attachments';

async function ensureSandboxDir(): Promise<string> {
  const base = FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? '';
  const dir = `${base}${ATTACHMENT_DIR_NAME}/`;
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

async function copyIntoSandbox(sourceUri: string, fileName: string): Promise<string> {
  const dir = await ensureSandboxDir();
  const safeName = cleanAttachmentFileName(fileName);
  const dest = `${dir}${Date.now()}_${createId('att')}_${safeName}`;
  await FileSystem.copyAsync({ from: sourceUri, to: dest });
  return dest;
}

function getActiveSandboxWorkspaceId(): string {
  const state = useSandboxStore.getState() as { activeWorkspaceId?: string };
  return state.activeWorkspaceId?.trim() || 'default';
}

function isPdfAttachment(name: string, mimeType?: string): boolean {
  return name.toLowerCase().endsWith('.pdf') || mimeType === 'application/pdf';
}

async function mountTextAttachmentInCodingSandbox(
  localUri: string,
  fileName: string,
): Promise<{ workspacePath: string; mountedWorkspaceId: string; preview: string } | null> {
  if (!useSandboxStore.getState().codingModeEnabled) return null;
  const workspaceId = getActiveSandboxWorkspaceId();
  try {
    // 写入完整 UTF-8 原文，绝不截断
    const content = await FileSystem.readAsStringAsync(localUri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    let existing;
    try {
      existing = await listWorkspaceFilesV2({ workspaceId, path: 'uploads' });
    } catch {
      existing = await listWorkspaceFiles('uploads');
    }
    const workspacePath = buildUniqueWorkspaceUploadPath(
      existing.map((entry) => entry.name),
      fileName,
    );
    try {
      await writeWorkspaceFileV2({ workspaceId, path: workspacePath, content });
    } catch {
      await writeWorkspaceFile(workspacePath, content);
    }
    return { workspacePath, mountedWorkspaceId: workspaceId, preview: content.slice(0, 240) };
  } catch {
    return null;
  }
}

/**
 * 在发送消息前兜底挂载尚未挂载或工作区已切换的文本附件到当前活跃沙盒工作区。
 */
export async function ensureAttachmentsMountedInSandbox(
  attachments: readonly ChatAttachment[],
): Promise<ChatAttachment[]> {
  if (!useSandboxStore.getState().codingModeEnabled || attachments.length === 0) {
    return [...attachments];
  }
  const activeWorkspaceId = getActiveSandboxWorkspaceId();
  const updated: ChatAttachment[] = [];

  for (const att of attachments) {
    if (att.kind !== 'document' || isPdfAttachment(att.name, att.mimeType)) {
      updated.push(att);
      continue;
    }
    if (
      att.sandboxed &&
      att.workspacePath &&
      att.mountedWorkspaceId === activeWorkspaceId
    ) {
      updated.push(att);
      continue;
    }
    const mounted = await mountTextAttachmentInCodingSandbox(att.localUri, att.name);
    if (mounted) {
      updated.push({
        ...att,
        workspacePath: mounted.workspacePath,
        mountedWorkspaceId: mounted.mountedWorkspaceId,
        sandboxed: true,
      });
    } else {
      updated.push(att);
    }
  }

  return updated;
}

async function resolveFileSize(uri: string, fallbackSize?: number | null): Promise<number> {
  if (typeof fallbackSize === 'number' && fallbackSize > 0) {
    return fallbackSize;
  }
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && typeof info.size === 'number') {
      return info.size;
    }
  } catch {
    // ignore
  }
  return 0;
}

async function compressImageIfNeeded(
  localUri: string,
  sizeBytes: number,
  width?: number,
  height?: number,
): Promise<{ uri: string; sizeBytes: number; width?: number; height?: number; mimeType?: string }> {
  if (sizeBytes <= MAX_IMAGE_BYTES) {
    return { uri: localUri, sizeBytes, width, height };
  }
  try {
    const ImageManipulator = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
    const passes: Array<{ maxDim: number; compress: number }> = [
      { maxDim: 1600, compress: 0.72 },
      { maxDim: 1200, compress: 0.52 },
    ];
    let currentUri = localUri;
    let currentWidth = width;
    let currentHeight = height;
    let currentSize = sizeBytes;

    for (const pass of passes) {
      const actions: import('expo-image-manipulator').Action[] = [];
      if (typeof currentWidth === 'number' && currentWidth > pass.maxDim) {
        actions.push({ resize: { width: pass.maxDim } });
      } else if (typeof currentHeight === 'number' && currentHeight > pass.maxDim) {
        actions.push({ resize: { height: pass.maxDim } });
      }
      const res = await ImageManipulator.manipulateAsync(currentUri, actions, {
        compress: pass.compress,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      if (currentUri !== localUri) {
        await FileSystem.deleteAsync(currentUri, { idempotent: true }).catch(() => undefined);
      }
      currentUri = res.uri;
      currentWidth = res.width;
      currentHeight = res.height;
      currentSize = await resolveFileSize(currentUri, null);
      if (currentSize <= MAX_IMAGE_BYTES) {
        break;
      }
    }

    if (currentUri !== localUri) {
      await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => undefined);
      const finalUri = await copyIntoSandbox(currentUri, `compressed_${Date.now()}.jpg`);
      await FileSystem.deleteAsync(currentUri, { idempotent: true }).catch(() => undefined);
      return {
        uri: finalUri,
        sizeBytes: currentSize,
        width: currentWidth,
        height: currentHeight,
        mimeType: 'image/jpeg',
      };
    }
  } catch {
    // 压缩失败则交由 validateAttachments 统一拦截提示
  }
  return { uri: localUri, sizeBytes, width, height };
}

async function buildImageAttachments(
  assets: readonly ImagePicker.ImagePickerAsset[],
  existing: readonly ChatAttachment[],
): Promise<PickAttachmentResult> {
  const built: ChatAttachment[] = [];
  for (let i = 0; i < assets.length; i += 1) {
    const asset = assets[i]!;
    const name = cleanAttachmentFileName(asset.fileName ?? `image_${Date.now()}_${i + 1}.jpg`);
    const initialMime = asset.mimeType ?? 'image/jpeg';
    const copiedUri = await copyIntoSandbox(asset.uri, name);
    const initialSize = await resolveFileSize(copiedUri, asset.fileSize);
    const finalImg = await compressImageIfNeeded(
      copiedUri,
      initialSize,
      asset.width,
      asset.height,
    );
    built.push({
      id: createId('att'),
      kind: 'image',
      name,
      mimeType: finalImg.mimeType ?? initialMime,
      sizeBytes: finalImg.sizeBytes,
      localUri: finalImg.uri,
      width: finalImg.width,
      height: finalImg.height,
    });
  }

  const check = validateAttachments(existing, built);
  if (!check.ok) {
    for (const item of built) {
      await FileSystem.deleteAsync(item.localUri, { idempotent: true }).catch(() => undefined);
    }
    return { ok: false, attachments: [], error: check.error };
  }
  return { ok: true, attachments: built };
}

export async function pickFromCamera(
  existing: readonly ChatAttachment[] = [],
): Promise<PickAttachmentResult> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    return {
      ok: false,
      attachments: [],
      error: '未获得相机权限，请在系统设置中允许访问相机后重试。',
    };
  }
  const res = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.8,
  });
  if (res.canceled || !res.assets || res.assets.length === 0) {
    return { ok: true, cancelled: true, attachments: [] };
  }
  return buildImageAttachments(res.assets, existing);
}

export async function pickFromLibrary(
  existing: readonly ChatAttachment[] = [],
): Promise<PickAttachmentResult> {
  const remaining = MAX_IMAGES_PER_MESSAGE - existing.filter((a) => a.kind === 'image').length;
  if (remaining <= 0) {
    return {
      ok: false,
      attachments: [],
      error: `单条消息最多支持 ${MAX_IMAGES_PER_MESSAGE} 张图片。`,
    };
  }
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    return {
      ok: false,
      attachments: [],
      error: '未获得相册权限，请在系统设置中允许访问照片后重试。',
    };
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: remaining,
    quality: 0.8,
  });
  if (res.canceled || !res.assets || res.assets.length === 0) {
    return { ok: true, cancelled: true, attachments: [] };
  }
  return buildImageAttachments(res.assets, existing);
}

export async function pickDocument(): Promise<PickAttachmentResult> {
  const res = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets || res.assets.length === 0) {
    return { ok: true, cancelled: true, attachments: [] };
  }
  const asset = res.assets[0]!;
  const name = cleanAttachmentFileName(asset.name || `document_${Date.now()}.txt`);
  const mimeType = asset.mimeType ?? 'text/plain';
  if (!isSupportedDocumentFile(name, mimeType)) {
    return {
      ok: false,
      attachments: [],
      error: '暂不支持该文件格式，请选择 .txt / .md / .json / .csv / 代码文件或 .pdf。',
    };
  }
  const localUri = await copyIntoSandbox(asset.uri, name);
  const sizeBytes = await resolveFileSize(localUri, asset.size);
  const parsed = await parseDocumentAttachment({
    id: createId('att'),
    kind: 'document',
    name,
    mimeType,
    sizeBytes,
    localUri,
  });
  const mounted = isPdfAttachment(name, mimeType)
    ? null
    : await mountTextAttachmentInCodingSandbox(localUri, name);
  return {
    ok: true,
    attachments: [
      mounted
        ? {
            ...parsed,
            workspacePath: mounted.workspacePath,
            mountedWorkspaceId: mounted.mountedWorkspaceId,
            sandboxed: true,
          }
        : parsed,
    ],
  };
}
