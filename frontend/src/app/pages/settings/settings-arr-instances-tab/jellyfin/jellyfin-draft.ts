import { inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ArrInstanceSettings } from '../../../../interfaces/settings/arr-instance-settings';
import { Choice, Discovery, JellyfinConnectionsService, JellyfinInstance, SeerrAccount } from './jellyfin-connections.service';
import { PlaybackDiagnosticsDialog } from './playback-diagnostics-dialog/playback-diagnostics.dialog';

const normalizeId = (id?: string | null) => id?.replaceAll('-', '').toLowerCase() ?? '';

export class JellyfinDraft {
  private readonly api = inject(JellyfinConnectionsService);
  private readonly dialogs = inject(MatDialog);
  readonly choices = signal<Discovery | null>(null);
  readonly accounts = signal<SeerrAccount[] | null>([]);
  readonly server: JellyfinInstance;
  private initial: string;
  private readonly savedMappings: Record<string, string>;
  private matches = new Map<string, SeerrAccount>();
  private unmapped = new Set<string>();

  constructor(instance?: JellyfinInstance) {
    this.server = instance
      ? structuredClone(instance)
      : {
          id: '',
          name: '',
          baseUrl: '',
          apiKey: '',
          provider: 'jellyfin',
          libraryIds: [],
          userIds: [],
          seerrUsers: {},
        };
    this.initial = JSON.stringify(this.server);
    this.savedMappings = { ...this.server.seerrUsers };
  }

  match(userId: string) {
    return this.matches.get(userId);
  }

  needsMapping(userId: string) {
    return this.unmapped.has(userId);
  }

  changed() {
    return JSON.stringify(this.server) !== this.initial;
  }

  valid() {
    return this.server.libraryIds.length > 0 && this.server.userIds.length > 0;
  }

  async discover(credentials: ArrInstanceSettings) {
    this.choices.set(null);
    const server = this.server;
    const options = await this.api.test({ ...server, ...credentials });
    const accounts = await this.api.accounts();
    const untouched = !this.changed();
    const selectAll = !server.id && !server.libraryIds.length && !server.userIds.length;
    const select = (items: Choice[], ids: string[]) =>
      selectAll ? items.map((item) => item.id) : ids.filter((id) => items.some((item) => item.id === id));
    server.libraryIds = select(options.libraries, server.libraryIds);
    server.userIds = select(options.users, server.userIds);
    if (server.id && untouched) this.initial = JSON.stringify(server);
    this.resolveMappings(options.users, accounts ?? []);
    this.accounts.set(accounts);
    this.choices.set(options);
  }

  // Mirrors the backend: a saved choice wins, otherwise exactly one Seerr account has to carry the Jellyfin ID.
  private resolveMappings(users: Choice[], accounts: SeerrAccount[]) {
    this.matches = new Map();
    this.unmapped = new Set();
    for (const user of users) {
      const matches = accounts.filter((account) => normalizeId(account.jellyfinUserId) === normalizeId(user.id));
      if (matches.length === 1) this.matches.set(user.id, matches[0]);
      const saved = this.savedMappings[user.id];
      const resolved = saved ? saved === '-' || accounts.some((account) => account.id === saved) : matches.length === 1;
      if (!resolved) this.unmapped.add(user.id);
    }
  }

  async save(credentials: ArrInstanceSettings) {
    const saved = await this.api.save({ ...this.server, ...credentials });
    this.server.id = saved.id;
    return saved.id;
  }

  diagnose() {
    this.dialogs.open(PlaybackDiagnosticsDialog, {
      data: { id: this.server.id, name: this.server.name },
      width: '760px',
      maxWidth: '95vw',
      autoFocus: 'first-heading',
    });
  }
}
