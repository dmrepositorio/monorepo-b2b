import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  adminLogin,
  adminLogout,
  adminMe,
  onSessaoExpirada,
  setAuthToken,
  type AdminUser,
} from '../lib/api';

type AuthState = {
  token: string | null;
  user: AdminUser | null;
  hydrated: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  restore: () => Promise<void>;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      hydrated: false,

      async login(email, password) {
        const { token, usuario } = await adminLogin(email, password);
        setAuthToken(token);
        set({ token, user: usuario });
      },

      logout() {
        // Sem esperar a API: sair não pode travar se ela estiver fora.
        const token = get().token;
        if (token) void adminLogout(token).catch(() => {});
        setAuthToken(null);
        set({ token: null, user: null });
      },

      async restore() {
        const token = get().token;
        if (!token) {
          set({ hydrated: true });
          return;
        }
        setAuthToken(token);
        try {
          const user = await adminMe();
          set({ user, hydrated: true });
        } catch {
          setAuthToken(null);
          set({ token: null, user: null, hydrated: true });
        }
      },
    }),
    {
      name: 'b2b-admin-auth',
      partialize: (s) => ({ token: s.token, user: s.user }),
      onRehydrateStorage: () => (state) => {
        void state?.restore();
      },
    },
  ),
);

onSessaoExpirada(() => {
  setAuthToken(null);
  useAuthStore.setState({ token: null, user: null });
});
