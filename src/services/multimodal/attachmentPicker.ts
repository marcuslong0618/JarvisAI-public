import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { createId } from '@/utils/id';
import { isSupportedDocumentFile, parseDocumentAttachment } from './documentParser';
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_MESSAGE,
  validateAttachments,
  type ChatAttachment,
} from './types';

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
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const dest = `${dir}${Date.now()}_${createId('att')}_${safeName}`;
  await FileSystem.copyAsync({ from: sourceUri, to: dest });
  return dest;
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
    const name = asset.fileName ?? `image_${Date.now()}_${i + 1}.jpg`;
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
  const name = asset.name || `document_${Date.now()}.txt`;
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
  return { ok: true, attachments: [parsed] };
}
