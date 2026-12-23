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

  protected currentPlanInterval(): number {
    return this.api.state()?.derived.plan_interval_minutes ?? this.draft()?.starting_interval_minutes ?? 15;
  }

  protected bmFollowupOptions(): number[] {
    const form = this.draft();
    if (!form) {
      return [15];
    }
    const low = form.min_interval_minutes;
    const plan = this.currentPlanInterval();
    const options: number[] = [];
    const start = Math.ceil(low / 5) * 5;
    for (let minutes = start; minutes <= plan; minutes += 5) {
      options.push(minutes);
    }
    if (plan >= low && !options.includes(plan)) {
      options.push(plan);
    }
    const current = form.bm_followup_minutes;
    if (current && !options.includes(current)) {
      options.push(current);
    }
    return options.sort((left, right) => left - right);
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
      const result = await this.api.testPush();
      this.notifyTone.set(result.ok ? 'ok' : 'error');
      this.notifyMessage.set(result.message);
    } finally {
      this.notifyBusy.set(false);
    }
  }
}
