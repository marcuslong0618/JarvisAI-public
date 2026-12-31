import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import {
  authClient,
  AuthError,
  jarvisHubClient,
  type AuthUser,
  type CloudEmailCodeSendResponse,
  type CloudPasswordResetResponse,
  type EmailCodePurpose,
  type LoginInput,
  type RegisterInput,
} from '@/services/auth/authClient';
import { useProviderStore } from '@/stores/providerStore';
import { logger } from '@/utils/logger';

/**
 * 账户状态。
 *
 * - 未登录时 user = null，设置页头像位显示「未登录」，不伪造用户名或 ID；
 * - accessToken 只保存在 SecureStore（iOS Keychain），不进入 zustand 持久化层；
 * - 所有错误只记录错误码，不记录密码、邮箱或 token。
 */

const TOKEN_KEY = 'jarvis.auth.accessToken';
const REFRESH_KEY = 'jarvis.auth.refreshToken';

type AuthStatus = 'idle' | 'loading' | 'signedIn' | 'signedOut';

type AuthState = {
  status: AuthStatus;
  /** 本地登录态是否仍在还原中；为 true 时 UI 不得闪烁「未登录」。 */
  authHydrating: boolean;
  user: AuthUser | null;
  /** 最近一次操作的用户可读错误；无错误为 null。 */
  error: string | null;
  hydrate: () => Promise<void>;
  register: (input: RegisterInput) => Promise<boolean>;
  login: (input: LoginInput) => Promise<boolean>;
  sendEmailCode: (
    email: string,
    purpose: EmailCodePurpose,
    turnstileToken?: string,
  ) => Promise<CloudEmailCodeSendResponse | null>;
  loginWithEmailCode: (input: {
    email: string;
    code: string;
    deviceFingerprint?: string;
    platform?: string;
  }) => Promise<boolean>;
  resetPassword: (input: {
    email: string;
    code: string;
    newPassword: string;
  }) => Promise<CloudPasswordResetResponse | null>;
  changePassword: (input: {
    currentPassword: string;
    newPassword: string;
    deviceFingerprint?: string;
    platform?: string;
  }) => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
};

function describe(error: unknown): string {
  if (error instanceof AuthError) {
    return error.message;
  }
  return '操作失败，请稍后重试。';
}

async function saveTokens(accessToken: string, refreshToken: string | null) {
  await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
  if (refreshToken !== null) {
    await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
  }
}

/** 读取当前 accessToken（仅供服务调用，界面不得展示）。 */
export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
}

async function clearTokens() {
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
  await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => undefined);
}

let authHydrateInFlight: Promise<void> | null = null;

function isDefinitiveAuthFailure(error: unknown): boolean {
  if (!(error instanceof AuthError)) {
    return false;
  }
  return (
    error.httpStatus === 401 ||
    error.httpStatus === 403 ||
    error.code === 'UNAUTHORIZED' ||
    error.code === 'FORBIDDEN'
  );
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'idle',
  authHydrating: true,
  user: null,
  error: null,

  hydrate: async () => {
    if (authHydrateInFlight !== null) {
      return authHydrateInFlight;
    }
    if (get().status === 'signedIn' && !get().authHydrating) {
      return;
    }
    authHydrateInFlight = (async () => {
      set({ authHydrating: true });
      try {
        const [token, refreshToken] = await Promise.all([
          SecureStore.getItemAsync(TOKEN_KEY).catch(() => null),
          SecureStore.getItemAsync(REFRESH_KEY).catch(() => null),
        ]);
        if (token === null && refreshToken === null) {
          useProviderStore.getState().clearCloudModels();
          set({ status: 'signedOut', authHydrating: false, user: null });
          return;
        }
        const user = await authClient.me(token ?? '');
        await jarvisHubClient.listCloudModels().catch(() => []);
        set({ status: 'signedIn', authHydrating: false, user });
      } catch (error) {
        logger.warn('Auth hydrate failed', {
          code: error instanceof AuthError ? error.code : 'UNKNOWN',
        });
        if (isDefinitiveAuthFailure(error)) {
          await clearTokens();
          useProviderStore.getState().clearCloudModels();
          set({ status: 'signedOut', authHydrating: false, user: null });
        } else {
          // 网络抖动、超时或 5xx 绝不清空本地登录态
          set((prev) => ({
            status: prev.user ? 'signedIn' : 'idle',
            authHydrating: false,
          }));
        }
      } finally {
        authHydrateInFlight = null;
      }
    })();
    return authHydrateInFlight;
  },

  register: async (input) => {
    set({ status: 'loading', authHydrating: false, error: null });
    try {
      const session = await authClient.register(input);
      await saveTokens(session.accessToken, session.refreshToken);
      set({ status: 'signedIn', authHydrating: false, user: session.user });
      return true;
    } catch (error) {
      set({ status: 'signedOut', authHydrating: false, error: describe(error) });
      return false;
    }
  },

  login: async (input) => {
    set({ status: 'loading', authHydrating: false, error: null });
    try {
      const session = await authClient.login(input);
      await saveTokens(session.accessToken, session.refreshToken);
      set({ status: 'signedIn', authHydrating: false, user: session.user });
      return true;
    } catch (error) {
      set({ status: 'signedOut', authHydrating: false, error: describe(error) });
      return false;
    }
  },

  sendEmailCode: async (email, purpose, turnstileToken) => {
    set({ error: null });
    try {
      return await authClient.sendEmailCode(email, purpose, turnstileToken);
    } catch (error) {
      set({ error: describe(error) });
      return null;
    }
  },

  loginWithEmailCode: async (input) => {
    set({ status: 'loading', error: null });
    try {
      const session = await authClient.loginWithEmailCode(input);
      await saveTokens(session.accessToken, session.refreshToken);
      set({ status: 'signedIn', user: session.user });
      return true;
    } catch (error) {
      set({ status: 'signedOut', error: describe(error) });
      return false;
    }
  },

  resetPassword: async (input) => {
    set({ error: null });
    try {
      return await authClient.resetPasswordWithEmailCode(input);
    } catch (error) {
      set({ error: describe(error) });
      return null;
    }
  },

  changePassword: async (input) => {
    set({ error: null });
    try {
      const session = await authClient.changePassword(input);
      await saveTokens(session.accessToken, session.refreshToken);
      set({ status: 'signedIn', user: session.user, error: null });
      return true;
    } catch (error) {
      set({ error: describe(error) });
      return false;
    }
  },

  logout: async () => {
    const refresh = await SecureStore.getItemAsync(REFRESH_KEY).catch(() => null);
    try {
      await authClient.logout(refresh);
    } catch (error) {
      logger.warn('Auth logout remote failed', {
        code: error instanceof AuthError ? error.code : 'UNKNOWN',
      });
    }
    await clearTokens();
    set({ status: 'signedOut', user: null, error: null });
  },

  clearError: () => set({ error: null }),
}));
