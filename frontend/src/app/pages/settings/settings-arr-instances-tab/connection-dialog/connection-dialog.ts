import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { merge } from 'rxjs';
import { JellyfinSelection } from '../jellyfin/jellyfin-selection/jellyfin-selection';
import { JellyfinDraft } from '../jellyfin/jellyfin-draft';
import { ConnectionInstance, ConnectionKind } from '../jellyfin/jellyfin-connections.service';
import { FeedbackState } from '../../../../interfaces/general/feedback-state';
import { ArrInstanceSettings } from '../../../../interfaces/settings/arr-instance-settings';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { AppSettingsService, ValidationProblemError } from '../../../../services/app-settings.service';
import { DuplicateWebhookError } from '../../../../services/arr-webhook-api.service';
import { normalizeBaseUrl } from '../../../../utils/base-utils';
import { createUuidV7 } from '../../../../utils/uuid-v7-utils';
import { FeedbackIconWidget } from '../../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../../widgets/info-icon/info-icon.widget';
import { ConnectionWebhooksService, callbackBaseUrl, validCallbackBase } from '../connection-webhooks.service';

export type RemovalResult = 'unchanged' | 'removed' | 'webhookRemoved';

export interface ConnectionDialogData {
  kind: ConnectionKind;
  index: number;
  instance?: ConnectionInstance;
  actions?: {
    isSyncing?: () => boolean;
    sync: () => Promise<void>;
    remove: (onStart: () => void) => Promise<RemovalResult>;
  };
  webhookEnabled: boolean;
}

@Component({
  selector: 'app-connection-dialog',
  host: { '(keydown.escape)': 'onEscape($event)' },
  imports: [
    NgOptimizedImage,
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatInputModule,
    MatSlideToggleModule,
    JellyfinSelection,
    MatTooltipModule,
    InfoIconWidget,
    FeedbackIconWidget,
  ],
  templateUrl: './connection-dialog.html',
  styleUrls: ['../connection-dialog-header.scss', './connection-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectionDialog implements OnInit {
  private readonly ref = inject(MatDialogRef<ConnectionDialog, boolean>);
  private readonly settings = inject(AppSettingsService);
  private readonly webhooks = inject(ConnectionWebhooksService);
  protected readonly i18n = inject(AppI18nService);
  protected readonly data = inject<ConnectionDialogData>(MAT_DIALOG_DATA);
  protected readonly seerr = this.data.kind === 'Seerr';
  protected readonly jellyfin =
    this.data.kind === 'Jellyfin'
      ? new JellyfinDraft(this.data.instance && 'provider' in this.data.instance ? this.data.instance : undefined)
      : null;
  protected readonly storedKey = !!this.data.instance;
  private id = this.jellyfin?.server.id ?? this.data.instance?.id ?? createUuidV7();
  protected readonly duplicates = signal(false);
  protected readonly initiallyEnabled = this.data.webhookEnabled;
  private readonly originalCallback = this.jellyfin?.server.callbackBaseUrl ?? callbackBaseUrl(this.data.instance?.webhookCallbackUrl);
  protected readonly callback = inject(NonNullableFormBuilder).control(this.originalCallback);
  protected readonly enabled = signal(this.initiallyEnabled);
  protected readonly consolidate = signal(false);
  protected readonly visible = signal(false);
  protected readonly tested = signal(false);
  protected readonly busy = signal<'test' | 'save' | 'sync' | 'confirmRemoval' | 'remove' | null>(null);
  protected readonly error = signal('');
  protected readonly testFeedback = signal<FeedbackState>(null);
  protected readonly saved = signal(false);
  private readonly validators = [Validators.required, Validators.pattern(/\S/), Validators.maxLength(255)];
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: [this.data.instance?.name ?? this.jellyfin?.server.name ?? (this.seerr ? 'Seerr' : ''), this.validators],
    baseUrl: [this.data.instance?.baseUrl ?? '', this.validators],
    apiKey: ['', this.storedKey ? [Validators.maxLength(255)] : this.validators],
  });

  private readonly initialValues = this.form.getRawValue();

  constructor() {
    effect((onCleanup) => {
      if (this.testFeedback() !== 'success') return;
      const timeout = setTimeout(() => this.testFeedback.set(null), 2200);
      onCleanup(() => clearTimeout(timeout));
    });

    const { baseUrl, apiKey } = this.form.controls;
    merge(baseUrl.valueChanges, apiKey.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.tested.set(false);
        this.jellyfin?.choices.set(null);
        this.testFeedback.set(null);
        this.error.set('');
      });
  }

  ngOnInit(): void {
    if (this.jellyfin && this.storedKey) void this.test(true);
  }

  private payload(): ArrInstanceSettings {
    const { name, baseUrl, apiKey } = this.form.getRawValue();
    return { id: this.id, name: name.trim(), baseUrl: baseUrl.trim(), ...(apiKey.trim() && { apiKey: apiKey.trim() }) };
  }

  protected async test(onOpen = false): Promise<void> {
    if (this.busy() || this.form.invalid || this.needsKey()) return;
    this.busy.set('test');
    this.testFeedback.set('loading');
    this.tested.set(false);
    this.error.set('');
    const payload = this.payload();
    try {
      if (this.data.kind === 'Jellyfin') {
        await this.jellyfin!.discover(payload);
      } else await this.settings.testConnection(this.data.kind, payload);
      const current = this.payload();
      this.tested.set(current.baseUrl === payload.baseUrl && current.apiKey === payload.apiKey);
      this.testFeedback.set(this.tested() && !onOpen ? 'success' : null);
    } catch (error) {
      this.testFeedback.set('error');
      this.showError(error, this.i18n.t('settings.connection.testError'));
    } finally {
      this.busy.set(null);
    }
  }

  private showError(error: unknown, fallback: string): void {
    if (error instanceof ValidationProblemError) {
      for (const [path, messages] of Object.entries(error.fieldErrors)) {
        const control = this.form.get(path.split('.').at(-1) ?? '');
        if (control && messages[0]) control.setErrors({ server: messages[0] });
      }
    }
    this.error.set(error instanceof Error && error.message ? error.message : fallback);
  }

  private async persist(instance: ArrInstanceSettings): Promise<void> {
    const { kind, index } = this.data;
    if (kind === 'Jellyfin') {
      this.id = await this.jellyfin!.save(instance);
    } else if (kind === 'Seerr') {
      const { id, baseUrl, apiKey } = instance;
      return this.settings.saveSeerrInstance({ id, baseUrl, ...(apiKey && { apiKey }) });
    } else if (kind === 'Radarr') {
      return this.settings.saveRadarrInstance(index, instance);
    } else {
      return this.settings.saveSonarrInstance(index, instance);
    }
  }

  protected canClose(): boolean {
    const busy = this.busy();
    return busy !== 'save' && busy !== 'confirmRemoval' && busy !== 'remove';
  }

  protected onEscape(event: Event): void {
    // The open select handles Escape in its overlay.
    if (event.defaultPrevented || (event.target instanceof Element && event.target.closest('[aria-expanded="true"]'))) return;
    this.close();
  }

  protected close(): void {
    if (this.canClose()) this.ref.close(this.saved());
  }

  protected actionsLocked(): boolean {
    return !!this.busy() || !!this.data.actions?.isSyncing?.();
  }

  protected async runAction(action: 'sync' | 'remove'): Promise<void> {
    const actions = this.data.actions;
    if (!actions || this.actionsLocked()) return;
    this.busy.set(action === 'remove' ? 'confirmRemoval' : action);
    try {
      if (action === 'sync') await actions.sync();
      else {
        const result = await actions.remove(() => this.busy.set('remove'));
        if (result !== 'unchanged') this.ref.close(result === 'webhookRemoved');
      }
    } finally {
      this.busy.set(null);
    }
  }

  canDeactivate(): boolean {
    if (!this.canClose()) return false;
    if (this.saved()) return !this.error();

    const { name, baseUrl, apiKey } = this.form.getRawValue();
    return (
      !this.jellyfin?.changed() &&
      name === this.initialValues.name &&
      baseUrl === this.initialValues.baseUrl &&
      apiKey === this.initialValues.apiKey &&
      this.enabled() === this.initiallyEnabled &&
      (!this.enabled() || (!this.consolidate() && this.callback.value === this.originalCallback))
    );
  }

  protected credentialsChanged(): boolean {
    const { baseUrl, apiKey } = this.form.controls;
    return baseUrl.value.trim() !== this.data.instance?.baseUrl || !!apiKey.value.trim();
  }

  protected addressChanged() {
    return this.storedKey && normalizeBaseUrl(this.form.controls.baseUrl.value.trim()) !== this.data.instance?.baseUrl;
  }

  protected needsKey() {
    return this.addressChanged() && !this.form.controls.apiKey.value.trim();
  }

  protected callbackInvalid(): boolean {
    return this.enabled() && !validCallbackBase(this.callback.value.trim());
  }

  protected canSave(): boolean {
    return (
      !this.actionsLocked() &&
      (this.saved() || (this.form.valid && !this.needsKey())) &&
      (!this.jellyfin || this.jellyfin.valid()) &&
      !(this.jellyfin && this.initiallyEnabled && this.addressChanged()) &&
      (this.tested() || !this.credentialsChanged()) &&
      !this.callbackInvalid() &&
      (!this.duplicates() || this.consolidate())
    );
  }

  protected async save(): Promise<void> {
    if (!this.canSave()) return;
    this.busy.set('save');
    this.error.set('');
    const instance = this.payload();
    try {
      if (!this.saved()) {
        await this.persist(instance);
        this.form.controls.apiKey.reset('', { emitEvent: false });
        this.saved.set(true);
      }
      await this.updateWebhook();
      this.ref.close(true);
    } catch (error) {
      if (error instanceof DuplicateWebhookError) this.duplicates.set(true);
      this.showError(error, this.i18n.t('settings.saveError'));
    } finally {
      this.busy.set(null);
    }
  }

  private async updateWebhook(): Promise<void> {
    const { kind } = this.data;
    if (!this.enabled()) {
      if (this.initiallyEnabled) await this.webhooks.remove(kind, this.id);
      return;
    }
    const base = normalizeBaseUrl(this.callback.value.trim());
    const result = await this.webhooks.configure(kind, this.id, base, this.consolidate());
    if (!result.configured) throw new Error(this.i18n.t('settings.push.notConfirmed'));
  }
}
