import { create } from 'zustand';
import {
  DEFAULT_ANNOUNCEMENT_THROTTLE_MS,
  defaultAnnouncementStorage,
  fetchActiveAnnouncements,
  filterUnreadAnnouncements,
  loadReadAnnouncementIds,
  saveReadAnnouncementIds,
  shouldFetchAnnouncements,
  tryNotifyUnreadAnnouncement,
  type AnnouncementItem,
  type AnnouncementKeyValueStorage,
  type FetchActiveAnnouncementsOptions,
  type LocalNotificationDispatcher,
} from '@/services/announcements/announcementService';

export type AnnouncementModalMode = 'unread' | 'all';

export interface AnnouncementStoreDeps {
  storage?: AnnouncementKeyValueStorage;
  fetchOptions?: FetchActiveAnnouncementsOptions;
  now?: () => number;
  throttleMs?: number;
  notificationDispatcher?: LocalNotificationDispatcher | null;
}

export interface RefreshAnnouncementsOptions {
  force?: boolean;
  /** 若为 true，拉取到新的未读公告时自动弹出弹窗（默认 true）。 */
  autoShowModal?: boolean;
}

export interface AnnouncementState {
  items: AnnouncementItem[];
  readIds: string[];
  hydrated: boolean;
  loading: boolean;
  lastFetchedAt: number | null;
  modalVisible: boolean;
  modalMode: AnnouncementModalMode;
  currentIndex: number;
  hydrate: () => Promise<void>;
  refreshSilently: (
    options?: RefreshAnnouncementsOptions,
  ) => Promise<AnnouncementItem[] | null>;
  openAllAnnouncements: () => Promise<void>;
  acknowledgeCurrent: () => Promise<void>;
  markAllRead: () => Promise<void>;
  closeModal: () => void;
  reset: () => void;
}

export function createAnnouncementStore(deps: AnnouncementStoreDeps = {}) {
  const storage = deps.storage ?? defaultAnnouncementStorage;
  const now = deps.now ?? (() => Date.now());
  const throttleMs = deps.throttleMs ?? DEFAULT_ANNOUNCEMENT_THROTTLE_MS;
  const notificationDispatcher = deps.notificationDispatcher ?? null;

  let inFlightRefresh: Promise<AnnouncementItem[] | null> | null = null;
  const notifiedIds = new Set<string>();

  return create<AnnouncementState>((set, get) => ({
    items: [],
    readIds: [],
    hydrated: false,
    loading: false,
    lastFetchedAt: null,
    modalVisible: false,
    modalMode: 'unread',
    currentIndex: 0,

    hydrate: async () => {
      if (get().hydrated) {
        return;
      }
      const readIds = await loadReadAnnouncementIds(storage);
      set({ readIds, hydrated: true });
    },

    refreshSilently: async (options = {}) => {
      const force = Boolean(options.force);
      const autoShowModal = options.autoShowModal ?? true;

      if (!get().hydrated) {
        await get().hydrate();
      }

      const nowMs = now();
      if (!shouldFetchAnnouncements(get().lastFetchedAt, nowMs, throttleMs, force)) {
        return get().items;
      }

      if (inFlightRefresh) {
        return inFlightRefresh;
      }

      const run = (async (): Promise<AnnouncementItem[] | null> => {
        set({ loading: true });
        try {
          const fetched = await fetchActiveAnnouncements(deps.fetchOptions);
          if (fetched === null) {
            return null;
          }

          const state = get();
          const unread = filterUnreadAnnouncements(fetched, state.readIds);
          const shouldOpen =
            autoShowModal &&
            unread.length > 0 &&
            !(state.modalVisible && state.modalMode === 'all');

          set({
            items: fetched,
            lastFetchedAt: now(),
            ...(shouldOpen
              ? {
                  modalVisible: true,
                  modalMode: 'unread' as const,
                  currentIndex: 0,
                }
              : {}),
          });

          const firstUnread = unread[0];
          if (firstUnread && !notifiedIds.has(firstUnread.id)) {
            notifiedIds.add(firstUnread.id);
            void tryNotifyUnreadAnnouncement(firstUnread, notificationDispatcher);
          }

          return fetched;
        } finally {
          set({ loading: false });
          inFlightRefresh = null;
        }
      })();

      inFlightRefresh = run;
      return run;
    },

    openAllAnnouncements: async () => {
      if (!get().hydrated) {
        await get().hydrate();
      }
      set({
        modalVisible: true,
        modalMode: 'all',
        currentIndex: 0,
      });
      await get().refreshSilently({ force: true, autoShowModal: false });
    },

    acknowledgeCurrent: async () => {
      const state = get();
      if (state.modalMode !== 'unread') {
        set({ modalVisible: false });
        return;
      }
      const unread = filterUnreadAnnouncements(state.items, state.readIds);
      const current = unread[state.currentIndex] ?? unread[0];
      if (!current) {
        set({ modalVisible: false, currentIndex: 0 });
        return;
      }

      const nextReadIds = await saveReadAnnouncementIds(
        [...state.readIds, current.id],
        storage,
      );
      const remaining = filterUnreadAnnouncements(state.items, nextReadIds);
      if (remaining.length === 0) {
        set({
          readIds: nextReadIds,
          modalVisible: false,
          currentIndex: 0,
        });
        return;
      }

      set({
        readIds: nextReadIds,
        currentIndex: Math.min(state.currentIndex, remaining.length - 1),
      });
    },

    markAllRead: async () => {
      const state = get();
      const allIds = state.items.map((item) => item.id);
      const nextReadIds = await saveReadAnnouncementIds(
        [...state.readIds, ...allIds],
        storage,
      );
      set({
        readIds: nextReadIds,
        ...(state.modalMode === 'unread'
          ? { modalVisible: false, currentIndex: 0 }
          : {}),
      });
    },

    closeModal: () => {
      set({ modalVisible: false, currentIndex: 0 });
    },

    reset: () => {
      inFlightRefresh = null;
      notifiedIds.clear();
      set({
        items: [],
        readIds: [],
        hydrated: false,
        loading: false,
        lastFetchedAt: null,
        modalVisible: false,
        modalMode: 'unread',
        currentIndex: 0,
      });
    },
  }));
}

export const useAnnouncementStore = createAnnouncementStore();
