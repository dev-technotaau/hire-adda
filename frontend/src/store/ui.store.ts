import { create } from 'zustand';

interface UIState {
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  /**
   * How many public-chrome layouts are on screen: PublicLayout's marketing
   * header and footer, not its in-app dashboard chrome. Root-layout widgets
   * meant for public pages only (the WhatsApp channel drawer) show while it's
   * above zero. A count, not a flag, because the outgoing page's layout can
   * unmount after the incoming one mounts.
   */
  publicChromeCount: number;

  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
  toggleMobileMenu: () => void;
  enterPublicChrome: () => void;
  leavePublicChrome: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  sidebarOpen: false,
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  publicChromeCount: 0,

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  toggleMobileMenu: () => set((s) => ({ mobileMenuOpen: !s.mobileMenuOpen })),
  enterPublicChrome: () => set((s) => ({ publicChromeCount: s.publicChromeCount + 1 })),
  leavePublicChrome: () =>
    set((s) => ({ publicChromeCount: Math.max(0, s.publicChromeCount - 1) })),
}));
