/// <reference types="jest" />
import { render, waitFor } from '@testing-library/react-native';
import { buildExternalPlayerUrl } from '../externalOpenService';
import FilesScreen from '../../../../app/files';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), navigate: jest.fn(), push: jest.fn() },
}));

jest.mock('@/services/security/apiKeyStore', () => ({
  getDesktopLinkStore: async () => ({
    readLink: async () => null,
  }),
}));

describe('externalOpenService 与独立文件管理页', () => {
  it('正确拼装 Infuse / VLC / nPlayer / SenPlayer 拉起 URL', () => {
    const httpUrl = 'http://192.168.1.10:7890/api/v1/files/stream/tok1/demo.mp4';
    const httpsUrl = 'https://mac.local:7890/api/v1/files/stream/tok1/demo.mp4';
    const encoded = encodeURIComponent(httpUrl);

    expect(buildExternalPlayerUrl('infuse', httpUrl)).toBe(
      `infuse://x-callback-url/play?url=${encoded}`,
    );
    expect(buildExternalPlayerUrl('vlc', httpUrl)).toBe(
      `vlc-x-callback://x-callback-url/stream?url=${encoded}`,
    );
    expect(buildExternalPlayerUrl('nplayer', httpUrl)).toBe(
      'nplayer-http://192.168.1.10:7890/api/v1/files/stream/tok1/demo.mp4',
    );
    expect(buildExternalPlayerUrl('nplayer', httpsUrl)).toBe(
      'nplayer-https://mac.local:7890/api/v1/files/stream/tok1/demo.mp4',
    );
    expect(buildExternalPlayerUrl('senplayer', httpUrl)).toBe(
      `senplayer://x-callback-url/play?url=${encoded}`,
    );
  });

  it('app/files.tsx 在未配对电脑时渲染温和纯黑白引导态', async () => {
    const { getByText } = await render(<FilesScreen />);
    await waitFor(() => {
      expect(getByText('尚未连接电脑端')).toBeTruthy();
      expect(getByText('前往设置配对')).toBeTruthy();
    });
  });
});
