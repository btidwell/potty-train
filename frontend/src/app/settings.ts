import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api } from './api';
import { BrowserSession, Settings } from './models';
import { Theme, ThemeId } from './theme';

@Component({
  selector: 'app-settings',
  imports: [FormsModule, RouterLink],
  templateUrl: './settings.html',
})
export class SettingsPage {
  protected readonly api = inject(Api);
  protected readonly theme = inject(Theme);
  protected readonly draft = signal<Settings | null>(null);
  protected readonly saved = signal(false);
  protected readonly canInvite = signal(false);
  protected readonly inviteMessage = signal('');
  protected readonly inviteTone = signal<'error' | 'ok'>('ok');
  protected inviteEmail = '';
  protected readonly sessions = signal<BrowserSession[] | null>(null);
  protected readonly confirmingSession = signal<string | null>(null);
  protected readonly notifyBusy = signal(false);
  protected readonly notifyMessage = signal('');
  protected readonly notifyTone = signal<'error' | 'ok'>('ok');
  private workerReady?: Promise<ServiceWorkerRegistration>;
  protected readonly zones = [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Phoenix',
    'America/Anchorage',
    'Pacific/Honolulu',
    'UTC',
  ];

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(this.api.registerViewReload(() => this.reloadFromServer()));
    effect(() => {
      const settings = this.api.state()?.settings;
      if (settings && !this.draft()) {
        const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const copy = structuredClone(settings);
        if (!copy.timezone) {
          copy.timezone = browserZone;
        }
        this.draft.set(copy);
      }
    });
    if (!this.api.state()) {
      void this.api.refresh();
    }
    void this.api.canInvite().then((allowed) => this.canInvite.set(allowed));
    void this.loadSessions();
  }

  protected address(ip: string): string {
    return ip.replaceAll(':', ':\u200b');
  }

  protected when(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  }

  protected async signOutDevice(id: string): Promise<void> {
    const ok = await this.api.revokeSession(id);
    if (ok && this.api.signedIn()) {
      this.confirmingSession.set(null);
      await this.loadSessions();
    }
  }

  private async loadSessions(): Promise<void> {
    this.sessions.set((await this.api.listSessions()) ?? []);
  }

  private async reloadFromServer(): Promise<void> {
    await this.loadSessions();
    const settings = this.api.state()?.settings;
    if (settings) {
      const copy = structuredClone(settings);
      if (!copy.timezone) {
        copy.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      }
      this.draft.set(copy);
      this.saved.set(false);
    }
    this.confirmingSession.set(null);
  }

  protected zoneOptions(): string[] {
    const current = this.draft()?.timezone;
    if (current && !this.zones.includes(current)) {
      return [current, ...this.zones];
    }
    return this.zones;
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    this.saved.set(false);
    const ok = await this.api.mutate('PUT', '/api/settings', { ...draft });
    if (ok) {
      this.draft.set(structuredClone(this.api.state()?.settings ?? draft));
      this.saved.set(true);
    }
  }

  protected logout(): void {
    this.api.logout();
  }

  protected setTheme(theme: ThemeId): void {
    this.theme.set(theme);
  }

  protected async invite(event: Event): Promise<void> {
    event.preventDefault();
    const result = await this.api.invite(this.inviteEmail);
    this.inviteTone.set(result.ok ? 'ok' : 'error');
    this.inviteMessage.set(result.message);
    if (result.ok) {
      this.inviteEmail = '';
    }
  }

  protected async sendTestNotification(): Promise<void> {
    if (this.notifyBusy()) {
      return;
    }
    this.notifyBusy.set(true);
    this.notifyMessage.set('');
    try {
      if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) {
        this.notifyTone.set('error');
        this.notifyMessage.set('Notifications are unavailable in this browser.');
        return;
      }
      let permission = Notification.permission;
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }
      if (permission !== 'granted') {
        this.notifyTone.set('error');
        this.notifyMessage.set(
          permission === 'denied'
            ? 'Notifications are blocked. Enable them in Settings → Notifications.'
            : 'Notification permission was not granted.',
        );
        return;
      }
      const registration = await this.ensureWorker();
      await navigator.serviceWorker.ready;
      const name = (this.draft()?.child_name || this.api.state()?.settings.child_name || '').trim();
      await registration.showNotification('Time to go potty', {
        body: name ? `${name}. Test alert.` : 'Test alert.',
        tag: `test:${Date.now()}`,
      });
      this.notifyTone.set('ok');
      this.notifyMessage.set('Test notification sent. If you heard nothing, check Sounds for this app in iPhone Settings.');
    } catch {
      this.workerReady = undefined;
      this.notifyTone.set('error');
      this.notifyMessage.set(
        this.installedApp()
          ? 'Could not show a notification.'
          : 'Install to Home Screen first, then try again.',
      );
    } finally {
      this.notifyBusy.set(false);
    }
  }

  private ensureWorker(): Promise<ServiceWorkerRegistration> {
    this.workerReady ??= navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    return this.workerReady;
  }

  private installedApp(): boolean {
    const nav = navigator as Navigator & { standalone?: boolean };
    return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
  }
}
