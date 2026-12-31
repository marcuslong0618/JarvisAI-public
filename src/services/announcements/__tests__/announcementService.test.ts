import {
  ANNOUNCEMENT_READ_IDS_STORAGE_KEY,
  DEFAULT_ANNOUNCEMENT_THROTTLE_MS,
  fetchActiveAnnouncements,
  filterUnreadAnnouncements,
  formatAnnouncementTime,
  getAnnouncementLevelLabel,
  loadReadAnnouncementIds,
  markAnnouncementsAsRead,
  resolveAnnouncementsEndpoint,
  saveReadAnnouncementIds,
  shouldFetchAnnouncements,
  tryNotifyUnreadAnnouncement,
  type AnnouncementItem,
  type AnnouncementKeyValueStorage,
  type FetchLike,
} from '@/services/announcements/announcementService';
import { createAnnouncementStore } from '@/stores/announcementStore';

function createMemoryStorage(): AnnouncementKeyValueStorage & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    async getItem(key: string) {
      return data.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

function makeItem(
  id: string,
  overrides: Partial<AnnouncementItem> = {},
): AnnouncementItem {
  return {
    id,
    title: `公告标题 ${id}`,
    content: `公告正文内容 ${id}`,
    level: 'info',
    target: 'app',
    pinned: false,
    active: true,
    starts_at: null,
    ends_at: null,
    created_at: '2026-12-31T08:00:00.000Z',
    updated_at: '2026-12-31T08:00:00.000Z',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('announcementService', () => {
  it('resolves default and custom cloud base URLs cleanly', () => {
    expect(resolveAnnouncementsEndpoint()).toBe(
      'https://api.trumpcard.cn/v1/announcements/active?target=app',
    );
    expect(resolveAnnouncementsEndpoint('https://custom.example.com///')).toBe(
      'https://custom.example.com/v1/announcements/active?target=app',
    );
  });

  it('fetches, normalizes, and deduplicates active announcements', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      requestedUrls.push(url);
      return jsonResponse({
        items: [
          makeItem('a1', { level: 'maintenance', pinned: true }),
          makeItem('a1', { title: '重复项应忽略' }),
          makeItem('a2', { level: 'promo' }),
          makeItem('a3', { active: false }),
          { id: '', title: '无效项', content: 'x' },
        ],
      });
    };

    const items = await fetchActiveAnnouncements({
      baseUrl: 'https://api.trumpcard.cn',
      fetchFn,
      sleep: async () => {},
    });

    expect(requestedUrls).toEqual([
      'https://api.trumpcard.cn/v1/announcements/active?target=app',
    ]);
    expect(items).not.toBeNull();
    expect(items?.map((item) => item.id)).toEqual(['a1', 'a2']);
    expect(items?.[0]?.level).toBe('maintenance');
    expect(items?.[0]?.pinned).toBe(true);
    expect(items?.[1]?.level).toBe('promo');
  });

  it('retries once on transient network error and succeeds', async () => {
    let calls = 0;
    const fetchFn: FetchLike = async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('Network request failed');
      }
      return jsonResponse({ items: [makeItem('a_retry')] });
    };

    const items = await fetchActiveAnnouncements({
      fetchFn,
      retryDelaysMs: [10],
      sleep: async () => {},
    });

    expect(calls).toBe(2);
    expect(items?.map((i) => i.id)).toEqual(['a_retry']);
  });

  it('silently falls back to null on network failure, HTTP 500, or invalid JSON', async () => {
    const failNet: FetchLike = async () => {
      throw new Error('Failed to fetch');
    };
    const fail500: FetchLike = async () => jsonResponse({ error: 'boom' }, 500);
    const badJson: FetchLike = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token');
        },
      }) as unknown as Response;

    await expect(
      fetchActiveAnnouncements({
        fetchFn: failNet,
        retryDelaysMs: [1],
        sleep: async () => {},
      }),
    ).resolves.toBeNull();

    await expect(
      fetchActiveAnnouncements({
        fetchFn: fail500,
        retryDelaysMs: [1],
        sleep: async () => {},
      }),
    ).resolves.toBeNull();

    await expect(
      fetchActiveAnnouncements({
        fetchFn: badJson,
        retryDelaysMs: [],
      }),
    ).resolves.toBeNull();
  });

  it('persists read IDs with deduplication and filters unread items', async () => {
    const storage = createMemoryStorage();
    expect(await loadReadAnnouncementIds(storage)).toEqual([]);

    await saveReadAnnouncementIds(['a1', 'a2', 'a1', '  '], storage);
    expect(await loadReadAnnouncementIds(storage)).toEqual(['a1', 'a2']);

    const merged = await markAnnouncementsAsRead(['a2', 'a3'], storage);
    expect(merged).toEqual(['a1', 'a2', 'a3']);
    expect(storage.data.get(ANNOUNCEMENT_READ_IDS_STORAGE_KEY)).toBe(
      JSON.stringify(['a1', 'a2', 'a3']),
    );

    const unread = filterUnreadAnnouncements(
      [makeItem('a1'), makeItem('a3'), makeItem('a4')],
      merged,
    );
    expect(unread.map((i) => i.id)).toEqual(['a4']);
  });

  it('evaluates throttle window accurately', () => {
    const now = 1_000_000;
    expect(shouldFetchAnnouncements(null, now)).toBe(true);
    expect(
      shouldFetchAnnouncements(
        now - DEFAULT_ANNOUNCEMENT_THROTTLE_MS + 1,
        now,
      ),
    ).toBe(false);
    expect(
      shouldFetchAnnouncements(now - DEFAULT_ANNOUNCEMENT_THROTTLE_MS, now),
    ).toBe(true);
    expect(shouldFetchAnnouncements(now - 1000, now, 300_000, true)).toBe(true);
  });

  it('silently skips or catches notification dispatcher errors', async () => {
    const item = makeItem('a_notify');
    await expect(tryNotifyUnreadAnnouncement(item, null)).resolves.toBe(false);
    await expect(
      tryNotifyUnreadAnnouncement(item, async () => {
        throw new Error('notification permission denied');
      }),
    ).resolves.toBe(false);
    await expect(
      tryNotifyUnreadAnnouncement(item, async () => {}),
    ).resolves.toBe(true);
  });

  it('formats level labels and timestamps safely', () => {
    expect(getAnnouncementLevelLabel('info')).toBe('系统通知');
    expect(getAnnouncementLevelLabel('promo')).toBe('活动公告');
    expect(getAnnouncementLevelLabel('maintenance')).toBe('系统维护');
    expect(formatAnnouncementTime(null)).toBe('');
    expect(formatAnnouncementTime('invalid-date')).toBe('');
    expect(formatAnnouncementTime('2026-12-31T08:05:00.000Z')).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    );
  });
});

describe('announcementStore', () => {
  it('throttles repeated refreshes within 5 minutes and allows force refresh', async () => {
    const storage = createMemoryStorage();
    let currentNow = 10_000;
    let fetchCount = 0;

    const store = createAnnouncementStore({
      storage,
      now: () => currentNow,
      throttleMs: 5 * 60 * 1000,
      fetchOptions: {
        fetchFn: async () => {
          fetchCount += 1;
          return jsonResponse({ items: [makeItem('a1')] });
        },
        retryDelaysMs: [],
      },
    });

    await store.getState().refreshSilently();
    expect(fetchCount).toBe(1);
    expect(store.getState().modalVisible).toBe(true);
    expect(store.getState().modalMode).toBe('unread');

    // Within 5 minutes: skipped
    currentNow += 60 * 1000;
    await store.getState().refreshSilently();
    expect(fetchCount).toBe(1);

    // Force refresh bypasses throttle
    await store.getState().refreshSilently({ force: true });
    expect(fetchCount).toBe(2);

    // After 5 minutes: fetches again
    currentNow += 5 * 60 * 1000;
    await store.getState().refreshSilently();
    expect(fetchCount).toBe(3);
  });

  it('supports viewing multiple unread announcements sequentially and marking all read', async () => {
    const storage = createMemoryStorage();
    const store = createAnnouncementStore({
      storage,
      fetchOptions: {
        fetchFn: async () =>
          jsonResponse({
            items: [makeItem('a1'), makeItem('a2'), makeItem('a3')],
          }),
        retryDelaysMs: [],
      },
    });

    await store.getState().refreshSilently();
    expect(store.getState().modalVisible).toBe(true);
    expect(store.getState().readIds).toEqual([]);

    // Acknowledge first -> advances to remaining unread, modal stays open
    await store.getState().acknowledgeCurrent();
    expect(store.getState().readIds).toEqual(['a1']);
    expect(store.getState().modalVisible).toBe(true);

    // Mark all read -> persists all and closes modal
    await store.getState().markAllRead();
    expect(store.getState().readIds).toEqual(['a1', 'a2', 'a3']);
    expect(store.getState().modalVisible).toBe(false);

    // Subsequent refresh with same items should NOT pop up modal
    await store.getState().refreshSilently({ force: true });
    expect(store.getState().modalVisible).toBe(false);
  });

  it('preserves existing announcements and stays silent on network failure', async () => {
    const storage = createMemoryStorage();
    let shouldFail = false;

    const store = createAnnouncementStore({
      storage,
      fetchOptions: {
        fetchFn: async () => {
          if (shouldFail) {
            throw new Error('Network request failed');
          }
          return jsonResponse({ items: [makeItem('a1')] });
        },
        retryDelaysMs: [],
      },
    });

    await store.getState().refreshSilently();
    expect(store.getState().items.map((i) => i.id)).toEqual(['a1']);

    shouldFail = true;
    const result = await store.getState().refreshSilently({ force: true });
    expect(result).toBeNull();
    expect(store.getState().items.map((i) => i.id)).toEqual(['a1']);
  });

  it('opens all announcements from settings without switching back to unread mode', async () => {
    const storage = createMemoryStorage();
    const store = createAnnouncementStore({
      storage,
      fetchOptions: {
        fetchFn: async () =>
          jsonResponse({ items: [makeItem('a1'), makeItem('a2')] }),
        retryDelaysMs: [],
      },
    });

    await store.getState().openAllAnnouncements();
    expect(store.getState().modalVisible).toBe(true);
    expect(store.getState().modalMode).toBe('all');
    expect(store.getState().items.map((i) => i.id)).toEqual(['a1', 'a2']);
  });
});
