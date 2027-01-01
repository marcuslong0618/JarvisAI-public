import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { cleanAttachmentFileName } from '@/services/multimodal/types';

export type ExternalPlayerId = 'infuse' | 'vlc' | 'nplayer' | 'senplayer';

export const EXTERNAL_PLAYERS: ReadonlyArray<{
  id: ExternalPlayerId;
  label: string;
  subtitle: string;
}> = [
  { id: 'infuse', label: 'Infuse', subtitle: '支持多音轨、杜比视界与外挂字幕' },
  { id: 'vlc', label: 'VLC', subtitle: '开源全能播放器，直接流式拉起' },
  { id: 'nplayer', label: 'nPlayer', subtitle: '支持 HTTP/HTTPS 远程直连播放' },
  { id: 'senplayer', label: 'SenPlayer', subtitle: '轻量高帧率流媒体播放器' },
];

export function buildExternalPlayerUrl(
  player: ExternalPlayerId,
  streamUrl: string,
): string {
  const cleanUrl = streamUrl.trim();
  const encoded = encodeURIComponent(cleanUrl);
  switch (player) {
    case 'infuse':
      return `infuse://x-callback-url/play?url=${encoded}`;
    case 'vlc':
      return `vlc-x-callback://x-callback-url/stream?url=${encoded}`;
    case 'nplayer':
      if (/^https:\/\//i.test(cleanUrl)) {
        return cleanUrl.replace(/^https:\/\//i, 'nplayer-https://');
      }
      if (/^http:\/\//i.test(cleanUrl)) {
        return cleanUrl.replace(/^http:\/\//i, 'nplayer-http://');
      }
      return `nplayer-http://${cleanUrl}`;
    case 'senplayer':
      return `senplayer://x-callback-url/play?url=${encoded}`;
  }
}

export async function openInExternalPlayer(
  player: ExternalPlayerId,
  streamUrl: string,
): Promise<void> {
  const targetUrl = buildExternalPlayerUrl(player, streamUrl);
  await Linking.openURL(targetUrl);
}

export async function copyStreamUrl(streamUrl: string): Promise<void> {
  await Clipboard.setStringAsync(streamUrl.trim());
}

export async function shareFileWithOtherApps(
  downloadUrl: string,
  filename: string,
): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('当前设备不支持系统分享菜单。');
  }
  const safeName = cleanAttachmentFileName(filename, 'jarvis_file');
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
  const localUri = `${baseDir}jarvis_share_${Date.now()}_${safeName}`;
  const result = await FileSystem.downloadAsync(downloadUrl, localUri);
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`下载缓存失败 (${result.status})`);
  }
  await Sharing.shareAsync(result.uri, {
    dialogTitle: filename,
  });
}
