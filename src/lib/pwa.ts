import { registerSW } from 'virtual:pwa-register';

type Listener = () => void;

class PwaManager {
  private offlineReady = false;
  private online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private listeners = new Set<Listener>();
  private initialized = false;
  private updateReady = false;
  private applyUpdate: (() => Promise<void>) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleOnlineChange(true));
      window.addEventListener('offline', () => this.handleOnlineChange(false));

      // If already controlled by a service worker, precache is active
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        if (navigator.serviceWorker.controller) {
          this.offlineReady = true;
        }
      }
    }
  }

  public init() {
    if (this.initialized) return;
    this.initialized = true;

    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    try {
      const updateSW = registerSW({
        immediate: true,
        onOfflineReady: () => {
          this.offlineReady = true;
          this.notify();
        },
        onNeedRefresh: () => {
          // Never force-reload while a sheet/form may hold unsaved work.
          // The update applies on next app open, or when the user confirms
          // via applyPendingUpdate() with no sheet open.
          this.updateReady = true;
          this.applyUpdate = async () => {
            await updateSW(true);
          };
          this.notify();
        },
        onRegistered: (registration) => {
          if (registration?.active) {
            this.offlineReady = true;
            this.notify();
          }
        },
      });
    } catch {
      // Ignore registration errors in unsupported contexts
    }
  }

  private handleOnlineChange(isOnline: boolean) {
    this.online = isOnline;
    this.notify();
  }

  private notify() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public isOnline(): boolean {
    return this.online;
  }

  public isOfflineReady(): boolean {
    return this.offlineReady;
  }

  public isUpdateReady(): boolean {
    return this.updateReady;
  }

  /** Apply a pending update only when no sheet/dialog is open. */
  public async applyPendingUpdate(): Promise<boolean> {
    if (!this.updateReady || !this.applyUpdate) return false;
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) {
      return false;
    }
    await this.applyUpdate();
    return true;
  }
}

export const pwaManager = new PwaManager();

