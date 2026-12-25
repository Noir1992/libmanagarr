import { HttpClient, HttpErrorResponse, HttpParams, HttpHeaders } from '@angular/common/http';
import { computed, inject, Injectable, signal, WritableSignal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  SymlinkCapabilityCheck,
  SymlinkDirectoryListing,
  SymlinkSettings,
  SymlinkSettingsInput,
} from '../interfaces/symlinks/symlink-settings';
import { SymlinkSuggestion } from '../interfaces/symlinks/symlink-suggestion';
import { ExistingLinkConfirmation, SymlinkFinding, SymlinkLink, SymlinkLinkPlan } from '../interfaces/symlinks/symlink-link';
import {
  PreviewSymlinkLinkRequest,
  SaveSymlinkLinkRequest,
  SpecialMoviePairRequest,
  SymlinkChoices,
  SymlinkRejection,
} from '../interfaces/symlinks/symlink-decisions';
import { TranslationKey } from './i18n/_i18n-key';
import { AppI18nService } from './app-i18n.service';

/** One action on one row: busy while it runs, the answer afterwards. */
export interface SymlinkActionState {
  busy?: boolean;
  deleting?: boolean;
  repairing?: boolean;
  error?: string | null;
  success?: boolean;
}

/**
 * The whole symlink area behind one set of signals: the path configuration with its capability answers,
 * the suggestions, the register of managed links and the archive of declines. Reads are cheap — the
 * backend serves them from the settings snapshot and the stored rows — so a reload after a write is the
 * normal way to learn what the row looks like now instead of guessing it here.
 */
@Injectable({ providedIn: 'root' })
export class SymlinkService {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(AppI18nService);
  private readonly url = '/api/settings/symlinks';

  private readonly settingsState = signal<SymlinkSettings | null>(null);
  private readonly suggestionsState = signal<SymlinkSuggestion[]>([]);
  private suggestionReadVersion = 0;
  private settingsReadVersion = 0;
  private rejectionReadVersion = 0;
  private countReadVersion = 0;
  private readonly applied = new Map<string, { generation: string; revision: number }>();

  isAreaCurrent(area: string, generation: string, revision: number): boolean {
    const applied = this.applied.get(area);
    return applied?.generation === generation && applied.revision >= revision;
  }

  private acknowledge(headers: HttpHeaders, ...areas: string[]): void {
    const generation = headers.get('X-Symlink-Generation');
    const revision = Number(headers.get('X-Symlink-Revision') ?? '-1');
    if (!generation || revision < 0 || !Number.isFinite(revision)) return;
    for (const area of areas) this.applied.set(area, { generation, revision });
  }

  private readonly countState = signal<number | null>(null);

  invalidateReads(): void {
    this.linkReadVersion++;
    this.suggestionReadVersion++;
    this.rejectionReadVersion++;
    this.settingsReadVersion++;
    this.countReadVersion++;
  }

  async refreshAreas(areas: ReadonlySet<string>): Promise<void> {
    if (areas.has('settings')) await this.loadSettings();
    if (areas.has('suggestions') || areas.has('rejections') || areas.has('settings')) await this.loadOverview();
    else if (areas.has('links')) await this.readLinks();
  }
  private capabilityReadVersion = 0;
  private readonly linksState = signal<SymlinkLink[]>([]);
  readonly deletionRefreshPending = signal(false);
  private linkReadVersion = 0;
  private progressRead: Promise<void> | null = null;
  private readonly rejectionsState = signal<SymlinkRejection[]>([]);
  private readonly suggestionBusy = signal<Record<string, SymlinkActionState>>({});
  private readonly linkBusy = signal<Record<string, SymlinkActionState>>({});
  private readonly repairAttempts = signal<Record<string, { revision: number | null; findings: SymlinkFinding[] }>>({});
  private readonly capabilityBusy = signal<Record<string, SymlinkActionState>>({});

  readonly settings = this.settingsState.asReadonly();
  readonly suggestions = this.suggestionsState.asReadonly();
  readonly pendingCount = computed(
    () =>
      this.countState() ??
      (this.settings()?.enabled === false ? 0 : this.suggestions().filter((value) => value.status === 'Pending').length),
  );
  readonly links = computed(() =>
    this.linksState().map((link) => {
      const attempt = this.repairAttempts()[link.id];
      if (!attempt) return link;
      // An accepted retry has not verified the old findings yet. Keep them until the worker answers.
      const findings = new Map(attempt.findings.map((finding) => [finding.code, finding]));
      for (const finding of link.findings) findings.set(finding.code, finding);
      return { ...link, findings: [...findings.values()] };
    }),
  );
  readonly rejections = this.rejectionsState.asReadonly();
  readonly suggestionStates = this.suggestionBusy.asReadonly();
  readonly linkStates = computed(() => {
    const states = { ...this.linkBusy() };
    for (const id of Object.keys(this.repairAttempts())) {
      states[id] = { ...states[id], busy: true, repairing: true, success: false };
    }
    return states;
  });
  readonly capabilityStates = this.capabilityBusy.asReadonly();

  readonly capabilityChecking = signal(false);
  readonly capabilityError = signal<string | null>(null);
  readonly settingsLoading = signal(false);
  readonly settingsError = signal<string | null>(null);
  readonly saving = signal(false);
  /** The refused field of a validation answer, so the form can put the sentence where it belongs. */
  readonly fieldErrors = signal<Record<string, string>>({});

  readonly overviewLoading = signal(false);
  readonly overviewError = signal<string | null>(null);

  browseDirectories(path: string | null): Promise<SymlinkDirectoryListing> {
    const params = path ? new HttpParams().set('path', path) : new HttpParams();
    return firstValueFrom(this.http.get<SymlinkDirectoryListing>(`${this.url}/directories`, { params }));
  }

  async loadSettings(): Promise<void> {
    const version = ++this.settingsReadVersion;
    this.settingsLoading.set(true);
    this.settingsError.set(null);
    try {
      const response = await firstValueFrom(this.http.get<SymlinkSettings>(this.url, { observe: 'response' }));
      if (version === this.settingsReadVersion) {
        this.settingsState.set(response.body);
        this.acknowledge(response.headers, 'settings');
      }
    } catch (error) {
      this.settingsError.set(this.message(error, 'settings.symlinks.loadError'));
      throw error;
    } finally {
      this.settingsLoading.set(false);
    }
  }

  /**
   * Saves the path configuration. The revision stays with the server, because it is what invalidates the
   * stored probe answers, and a refused save keeps the draft as typed: rebuilding the form from the
   * server here would throw away the edit that was meant to fix it.
   */
  async saveSettings(settings: SymlinkSettingsInput): Promise<SymlinkSettings> {
    this.invalidateReads();
    const { mediaRoot } = settings;
    const wasEnabled = this.settings()?.enabled !== false;
    const enabled = settings.enabled ?? this.settings()?.enabled ?? true;
    this.saving.set(true);
    this.settingsError.set(null);
    this.fieldErrors.set({});
    try {
      const saved = await firstValueFrom(this.http.put<SymlinkSettings>(this.url, { mediaRoot, enabled }));
      this.invalidateReads();
      this.capabilityReadVersion++;
      this.capabilityChecking.set(false);
      this.capabilityError.set(null);
      const isEnabled = saved.enabled !== false;
      // Responses started before the switch changed must not replace the new state.
      if (wasEnabled !== isEnabled) {
        this.invalidateReads();
        this.countState.set(isEnabled ? null : 0);
      }
      this.settingsState.set(saved);
      if (!wasEnabled && isEnabled) void this.refreshCount();
      return saved;
    } catch (error) {
      this.fieldErrors.set(this.fields(error));
      const message = this.message(error, 'settings.symlinks.saveError');
      this.settingsError.set(message);
      throw new Error(message, { cause: error });
    } finally {
      this.saving.set(false);
    }
  }

  async checkCapabilities(): Promise<void> {
    const version = ++this.capabilityReadVersion;
    this.capabilityChecking.set(true);
    this.capabilityError.set(null);
    try {
      const checked = await firstValueFrom(this.http.post<SymlinkSettings>(`${this.url}/capability-check`, null));
      if (version === this.capabilityReadVersion) this.settingsState.set(checked);
    } catch (error) {
      if (version === this.capabilityReadVersion) this.capabilityError.set(this.message(error, 'settings.symlinks.capability.checkError'));
      throw error;
    } finally {
      if (version === this.capabilityReadVersion) this.capabilityChecking.set(false);
    }
  }

  /** Probes one storage area; the answer replaces the stored one for that area, stale or not. */
  async testCapability(storageAreaId: string): Promise<SymlinkCapabilityCheck> {
    return this.perform(this.capabilityBusy, storageAreaId, () =>
      firstValueFrom(
        this.http.post<SymlinkCapabilityCheck>(`${this.url}/storage-areas/${encodeURIComponent(storageAreaId)}/capability-test`, null),
      ).then((check) => {
        this.settingsState.update((settings) =>
          settings === null ? settings : { ...settings, capabilityChecks: this.withCheck(settings.capabilityChecks, check) },
        );
        return check;
      }),
    );
  }

  async loadOverview(): Promise<void> {
    this.overviewLoading.set(true);
    this.overviewError.set(null);
    try {
      await this.readOverview();
    } catch (error) {
      this.overviewError.set(this.message(error, 'symlinks.loadError'));
      throw error;
    } finally {
      this.overviewLoading.set(false);
    }
  }

  /** What confirming a pair would do; it writes neither a row nor a file, so looking is free. */
  previewLink(request: PreviewSymlinkLinkRequest): Promise<SymlinkLinkPlan> {
    return firstValueFrom(this.http.post<SymlinkLinkPlan>(`${this.url}/preview`, request));
  }

  async confirmSuggestion(
    id: string,
    configRevision: number,
    sourceVersion?: string | null,
    existingLink?: ExistingLinkConfirmation,
  ): Promise<SymlinkLink> {
    const link = await this.perform(
      this.suggestionBusy,
      id,
      () =>
        firstValueFrom(
          this.http.post<SymlinkLink>(`${this.url}/suggestions/${encodeURIComponent(id)}/confirm`, {
            configRevision,
            ...(sourceVersion === undefined ? {} : { sourceVersion }),
            ...(existingLink === undefined ? {} : { existingLink }),
          }),
        ),
      // A refused revision is the path configuration having moved, so the form and the answers age out too,
      // and the offer list is read again rather than left there to earn the same refusal a second time.
      () => Promise.all([this.loadSettings(), this.readSuggestions()]),
    );
    this.linkReadVersion++;
    this.acceptLink(link, true);
    await this.reload(() => this.readSuggestions());
    return link;
  }

  async rejectSuggestion(id: string, detail: string | null): Promise<SymlinkSuggestion> {
    const rejected = await this.perform(this.suggestionBusy, id, () =>
      firstValueFrom(this.http.post<SymlinkSuggestion>(`${this.url}/suggestions/${encodeURIComponent(id)}/reject`, { detail })),
    );
    this.suggestionsState.update((suggestions) =>
      suggestions.map((suggestion) => (suggestion.id === id && suggestion.revision <= rejected.revision ? rejected : suggestion)),
    );
    await this.reload(() => this.readRejections());
    return rejected;
  }

  /** Forgets one decline, which lets the next pass offer the pair again. */
  async reactivateRejection(pair: SpecialMoviePairRequest): Promise<void> {
    this.invalidateReads();
    await firstValueFrom(this.http.post<void>(`${this.url}/rejections/reactivate`, pair));
    this.invalidateReads();
    this.rejectionsState.update((rejections) =>
      rejections.filter(
        (rejection) =>
          rejection.radarrInstanceId !== pair.radarrInstanceId ||
          rejection.radarrMovieId !== pair.radarrMovieId ||
          rejection.sonarrInstanceId !== pair.sonarrInstanceId ||
          rejection.sonarrSeriesId !== pair.sonarrSeriesId ||
          rejection.sonarrEpisodeId !== pair.sonarrEpisodeId,
      ),
    );
    await this.reload(() => this.readSuggestions());
  }

  /**
   * Looks at one row now. It is the same comparison the scheduled pass runs over the whole register, so the
   * answer is the row as the register holds it afterwards — with what the look found, not with what was hoped.
   */
  async checkLink(id: string): Promise<SymlinkLink> {
    const checked = await this.perform(
      this.linkBusy,
      id,
      () => firstValueFrom(this.http.post<SymlinkLink>(`${this.url}/links/${encodeURIComponent(id)}/check`, null)),
      () => this.readLinks(),
    );
    this.acceptLink(checked);
    return checked;
  }

  async setFollowUp(id: string, autoFollowUp: boolean, revision: number): Promise<SymlinkLink> {
    const updated = await this.perform(
      this.linkBusy,
      id,
      () => firstValueFrom(this.http.put<SymlinkLink>(`${this.url}/links/${encodeURIComponent(id)}/follow-up`, { autoFollowUp, revision })),
      () => this.readLinks(),
    );
    this.acceptLink(updated);
    return updated;
  }

  async acknowledgeCleanup(id: string, revision: number): Promise<void> {
    await this.perform(
      this.linkBusy,
      id,
      () => firstValueFrom(this.http.post<void>(`${this.url}/links/${encodeURIComponent(id)}/acknowledge-cleanup`, { revision })),
      () => this.readOverview(),
    );
    await this.reload(() => this.readOverview());
  }

  async deleteLink(id: string, revision: number): Promise<void> {
    if (
      this.linkBusy()[id]?.deleting ||
      this.links().some((link) => link.id === id && ['DeletePending', 'CleanupPending'].includes(link.operationStatus))
    )
      return;
    this.updateState(this.linkBusy, id, { deleting: true });
    try {
      const target = this.links().find((link) => link.id === id);
      await this.perform(this.linkBusy, id, () => this.deleteCurrentRevision(id, revision, target));
      // Keep the cleanup row locked until the server has finished refreshing its suggestions.
      this.linkReadVersion++;
      this.linksState.update((links) => links.map((link) => (link.id === id ? { ...link, operationStatus: 'CleanupPending' } : link)));
      await this.reload(() => this.readOverview());
    } catch (error) {
      // A failed response may still have left a durable deletion queued on the server.
      await this.reload(() => this.readOverview());
      this.updateState(this.linkBusy, id, { deleting: false });
      throw error;
    }
  }

  private async deleteCurrentRevision(id: string, revision: number, target: SymlinkLink | undefined): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await firstValueFrom(
          this.http.delete<void>(`${this.url}/links/${encodeURIComponent(id)}`, {
            params: new HttpParams().set('revision', String(revision)),
          }),
        );
        return;
      } catch (error) {
        if (!(error instanceof HttpErrorResponse) || error.status !== 409 || !target || attempt === 2) throw error;
        const next = await this.retryRevision(id, revision, target, error);
        if (next === null) return;
        revision = next;
      }
    }
  }

  private async retryRevision(id: string, revision: number, target: SymlinkLink, error: HttpErrorResponse): Promise<number | null> {
    const rows = await firstValueFrom(this.http.get<SymlinkLink[]>(`${this.url}/links`));
    const current = rows.find((link) => link.id === id);
    // A deletion completed by another pass already fulfils the request.
    if (!current) return null;
    // Setup may advance the revision and rename the link; changing its pairing or source needs a new decision.
    if (
      current.radarrInstanceId !== target.radarrInstanceId ||
      current.radarrMovieId !== target.radarrMovieId ||
      current.sonarrInstanceId !== target.sonarrInstanceId ||
      current.sonarrSeriesId !== target.sonarrSeriesId ||
      current.sonarrEpisodeId !== target.sonarrEpisodeId ||
      current.radarrFileId !== target.radarrFileId ||
      current.sourcePath !== target.sourcePath ||
      current.sourceVersion !== target.sourceVersion
    )
      throw error;
    if (['DeletePending', 'CleanupPending'].includes(current.operationStatus)) return null;
    if (!['Pending', 'Active'].includes(current.operationStatus) || current.revision <= revision) throw error;
    return current.revision;
  }

  loadChoices(): Promise<SymlinkChoices> {
    return firstValueFrom(this.http.get<SymlinkChoices>(`${this.url}/choices`));
  }

  async saveLink(request: SaveSymlinkLinkRequest, id?: string): Promise<SymlinkLink> {
    const link = await this.perform(
      this.linkBusy,
      id ?? 'new',
      () =>
        firstValueFrom(
          id
            ? this.http.put<SymlinkLink>(`${this.url}/links/${encodeURIComponent(id)}`, request)
            : this.http.post<SymlinkLink>(`${this.url}/links`, request),
        ),
      () => this.readLinks(),
    );
    this.linkReadVersion++;
    this.acceptLink(link, true);
    return link;
  }

  async retryLink(id: string, revision: number): Promise<SymlinkLink> {
    if (this.repairAttempts()[id]) throw new Error('A repair is already in progress.');
    const original = this.linksState().find((link) => link.id === id);
    this.repairAttempts.update((attempts) => ({ ...attempts, [id]: { revision: null, findings: original?.findings ?? [] } }));
    try {
      const link = await this.perform(
        this.linkBusy,
        id,
        () => firstValueFrom(this.http.post<SymlinkLink>(`${this.url}/links/${encodeURIComponent(id)}/retry`, { revision })),
        () => this.readLinks(),
      );
      this.linksState.update((values) => values.map((value) => (value.id === link.id && value.revision <= link.revision ? link : value)));
      this.repairAttempts.update((attempts) => ({ ...attempts, [id]: { ...attempts[id], revision: link.revision } }));
      this.reconcileRepairs(this.linksState());
      return link;
    } catch (error) {
      this.removeRepair(id);
      throw error;
    }
  }

  private acceptLink(link: SymlinkLink, insert = false): void {
    this.linksState.update((links) => {
      const existing = links.find((value) => value.id === link.id);
      if (existing && existing.revision > link.revision) return links;
      if (existing) return links.map((value) => (value.id === link.id ? link : value));
      return insert ? [link, ...links] : links;
    });
  }

  private removeRepair(id: string): void {
    this.repairAttempts.update((attempts) => {
      const remaining = { ...attempts };
      delete remaining[id];
      return remaining;
    });
  }

  private reconcileRepairs(links: SymlinkLink[]): void {
    for (const [id, attempt] of Object.entries(this.repairAttempts())) {
      if (attempt.revision === null) continue;
      const link = links.find((value) => value.id === id);
      if (!link) {
        this.removeRepair(id);
        continue;
      }
      if (link.revision < attempt.revision) continue;
      const blocked =
        link.operationStatus === 'Conflict' ||
        link.findings.some(
          (finding) =>
            !['language-mapping-unavailable', 'renaming-disabled', 'source-replaced', 'restored-unchecked'].includes(finding.code),
        );
      const completed = link.operationStatus === 'Active' && link.setupStep === 'Completed';
      if (blocked || completed) {
        this.removeRepair(id);
        this.updateState(this.linkBusy, id, { success: completed && !blocked });
      }
    }
  }

  async refreshCount(strict = false): Promise<void> {
    const version = ++this.countReadVersion;
    try {
      const response = await firstValueFrom(this.http.get<{ count: number }>(`${this.url}/count`, { observe: 'response' }));
      if (version === this.countReadVersion) {
        this.countState.set(response.body?.count ?? 0);
        this.acknowledge(response.headers, 'count');
      }
    } catch (error) {
      this.overviewError.set(this.message(error, 'symlinks.loadError'));
      if (strict) throw error;
    }
  }

  refreshProgress(): Promise<void> {
    if (this.progressRead) return this.progressRead;
    this.progressRead = this.reload(() => this.readOverview()).finally(() => {
      this.progressRead = null;
    });
    return this.progressRead;
  }

  private async readOverview(): Promise<void> {
    const rejectionVersion = ++this.rejectionReadVersion;
    const linksVersion = ++this.linkReadVersion;
    const response = await firstValueFrom(this.http.get<SymlinkLink[]>(`${this.url}/links`, { observe: 'response' }));
    if (linksVersion !== this.linkReadVersion) return;
    const links = response.body ?? [];
    const suggestionsVersion = ++this.suggestionReadVersion;
    const [suggestions, rejections] = await Promise.all([
      firstValueFrom(this.http.get<SymlinkSuggestion[]>(`${this.url}/suggestions`, { observe: 'response' })),
      firstValueFrom(this.http.get<SymlinkRejection[]>(`${this.url}/rejections`, { observe: 'response' })),
    ]);
    if (linksVersion !== this.linkReadVersion) return;
    if (rejectionVersion !== this.rejectionReadVersion) return;
    const revision = response.headers.get('X-Symlink-Revision');
    const generation = response.headers.get('X-Symlink-Generation');
    if (
      revision === '-1' ||
      [suggestions, rejections].some(
        (value) => value.headers.get('X-Symlink-Revision') !== revision || value.headers.get('X-Symlink-Generation') !== generation,
      )
    ) {
      throw new Error('Symlink state changed during the read.');
    }
    if (suggestionsVersion !== this.suggestionReadVersion) {
      await this.readOverview();
      return;
    }
    this.acknowledge(response.headers, 'links', 'suggestions', 'rejections');
    this.deletionRefreshPending.set(response.headers.get('X-LibManagarr-Deletion-Refresh-Pending') === 'true');
    // Publish removal and refreshed suggestions together, after all reads have succeeded.
    this.reconcileRepairs(links);
    this.linksState.set(links);
    this.linkBusy.update((states) =>
      Object.fromEntries(
        Object.entries(states).map(([id, state]) => [
          id,
          state.deleting && !state.busy
            ? {
                ...state,
                deleting: links.some((link) => link.id === id && ['DeletePending', 'CleanupPending'].includes(link.operationStatus)),
              }
            : state,
        ]),
      ),
    );
    this.suggestionsState.set(suggestions.body ?? []);
    this.rejectionsState.set(rejections.body ?? []);
    this.overviewError.set(null);
  }

  private readSuggestions(): Promise<void> {
    const version = ++this.suggestionReadVersion;
    return firstValueFrom(this.http.get<SymlinkSuggestion[]>(`${this.url}/suggestions`, { observe: 'response' })).then((response) => {
      if (version === this.suggestionReadVersion) {
        this.suggestionsState.set(response.body ?? []);
        this.acknowledge(response.headers, 'suggestions');
      }
    });
  }

  private readRejections(): Promise<void> {
    const version = ++this.rejectionReadVersion;
    return firstValueFrom(this.http.get<SymlinkRejection[]>(`${this.url}/rejections`, { observe: 'response' })).then((response) => {
      if (version === this.rejectionReadVersion) {
        this.rejectionsState.set(response.body ?? []);
        this.acknowledge(response.headers, 'rejections');
      }
    });
  }

  private readLinks(): Promise<void> {
    const version = ++this.linkReadVersion;
    return firstValueFrom(this.http.get<SymlinkLink[]>(`${this.url}/links`, { observe: 'response' })).then((response) => {
      if (version === this.linkReadVersion) {
        const links = response.body ?? [];
        this.reconcileRepairs(links);
        this.linksState.set(links);
        this.acknowledge(response.headers, 'links');
      }
    });
  }

  /**
   * Runs a reload whose failure may not undo the action that earned it: the row changed either way, so
   * the read problem is reported on its own instead of as a failed action.
   */
  private async reload(reload: () => Promise<unknown>): Promise<void> {
    try {
      await reload();
    } catch (error) {
      this.overviewError.set(this.message(error, 'symlinks.loadError'));
    }
  }

  private withCheck(checks: SymlinkCapabilityCheck[], check: SymlinkCapabilityCheck): SymlinkCapabilityCheck[] {
    return [...checks.filter((existing) => existing.storageAreaId !== check.storageAreaId), check];
  }

  /**
   * Runs one action on one row. A row that moved underneath the view answers 409, and the answer to that
   * is fresh rows while the conflict stays visible — the next attempt then presents the revision the
   * server is holding instead of the one this view remembers.
   */
  private async perform<T>(
    states: WritableSignal<Record<string, SymlinkActionState>>,
    key: string,
    request: () => Promise<T>,
    conflict?: () => Promise<unknown>,
  ): Promise<T> {
    this.invalidateReads();
    this.updateState(states, key, { busy: true, error: null, success: false });
    try {
      const result = await request();
      this.invalidateReads();
      this.updateState(states, key, { success: true });
      return result;
    } catch (error) {
      const message = this.message(error, 'symlinks.actionError');
      if (error instanceof HttpErrorResponse && error.status === 409 && conflict) {
        await this.reload(conflict);
      }
      this.updateState(states, key, { error: message });
      throw new Error(message, { cause: error });
    } finally {
      this.updateState(states, key, { busy: false });
    }
  }

  private updateState(states: WritableSignal<Record<string, SymlinkActionState>>, key: string, value: SymlinkActionState): void {
    states.update((current) => ({ ...current, [key]: { ...current[key], ...value } }));
  }

  private fields(error: unknown): Record<string, string> {
    if (!(error instanceof HttpErrorResponse)) return {};
    const flattened: Record<string, string> = {};
    for (const [field, messages] of Object.entries((error.error as { errors?: Record<string, string[]> } | null)?.errors ?? {})) {
      const first = messages[0];
      if (first) flattened[field] = first;
    }
    return flattened;
  }

  private message(error: unknown, fallbackKey: TranslationKey): string {
    if (error instanceof HttpErrorResponse) {
      const problem = error.error as { title?: string; detail?: string; errors?: Record<string, string[]> } | null;
      return (
        Object.values(problem?.errors ?? {})
          .flat()
          .join(' ') ||
        problem?.detail ||
        problem?.title ||
        this.i18n.t(fallbackKey)
      );
    }
    return error instanceof Error ? error.message : this.i18n.t(fallbackKey);
  }
}
