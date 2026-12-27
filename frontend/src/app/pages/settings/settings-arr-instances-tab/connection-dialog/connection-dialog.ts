import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { merge } from 'rxjs';
import { ArrApplicationKind } from '../../../../interfaces/general/arr-application-kind';
import { FeedbackState } from '../../../../interfaces/general/feedback-state';
import { ArrInstanceSettings } from '../../../../interfaces/settings/arr-instance-settings';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { AppSettingsService, ValidationProblemError } from '../../../../services/app-settings.service';
import { createUuidV7 } from '../../../../utils/uuid-v7-utils';
import { FeedbackIconWidget } from '../../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../../widgets/info-icon/info-icon.widget';
import { ConnectionWebhooksService, hasIncompleteWebhook, WebhookStatus } from '../connection-webhooks.service';

export interface PartialConnectionSave {
  revision: string;
  offerCleanup: boolean;
}

export interface ConnectionDialogData {
  kind: ArrApplicationKind;
  index: number;
  instance?: ArrInstanceSettings;
  actions?: {
    sync: () => Promise<void>;
    remove: (onStart: () => void, partial?: PartialConnectionSave) => Promise<boolean>;
  };
  status: WebhookStatus | null;
}

@Component({
  selector: 'app-connection-dialog',
  host: { '(keydown.escape)': 'close()' },
  imports: [
    NgOptimizedImage,
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatInputModule,
    MatSlideToggleModule,
    MatTooltipModule,
    InfoIconWidget,
    FeedbackIconWidget,
  ],
  templateUrl: './connection-dialog.html',
  styleUrls: ['../connection-dialog-header.scss', './connection-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectionDialog {
  private readonly ref = inject(MatDialogRef<ConnectionDialog, boolean>);
  private readonly settings = inject(AppSettingsService);
  private readonly webhooks = inject(ConnectionWebhooksService);
  protected readonly i18n = inject(AppI18nService);
  protected readonly data = inject<ConnectionDialogData>(MAT_DIALOG_DATA);
  protected readonly seerr = this.data.kind === 'Seerr';
  private readonly id = this.data.instance?.id ?? createUuidV7();
  private readonly status = this.data.status;
  protected readonly conflict = this.status && 'ownershipConflict' in this.status && this.status.ownershipConflict;
  protected readonly duplicates = this.status && 'duplicates' in this.status && this.status.duplicates > 0;
  protected readonly unknown = !!this.data.instance && !this.status?.reachable;
  protected readonly incomplete = hasIncompleteWebhook(this.status);
  protected readonly initiallyEnabled = this.status?.configured ?? false;
  protected readonly enabled = signal(this.initiallyEnabled);
  protected readonly consolidate = signal(false);
  protected readonly visible = signal(false);
  protected readonly tested = signal(false);
  protected readonly busy = signal<'test' | 'save' | 'sync' | 'confirmRemoval' | 'remove' | null>(null);
  protected readonly error = signal('');
  protected readonly testFeedback = signal<FeedbackState>(null);
  protected readonly saved = signal(false);
  private savedRevision: string | null = null;
  private partialSave?: PartialConnectionSave;
  private readonly validators = [Validators.required, Validators.pattern(/\S/), Validators.maxLength(255)];
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: [this.data.instance?.name ?? (this.seerr ? 'Seerr' : ''), this.validators],
    baseUrl: [this.data.instance?.baseUrl ?? '', this.validators],
    apiKey: [this.data.instance?.apiKey ?? '', this.validators],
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
        this.testFeedback.set(null);
        this.error.set('');
      });
  }

  private payload(): ArrInstanceSettings {
    const { name, baseUrl, apiKey } = this.form.getRawValue();
    return { id: this.id, name: name.trim(), baseUrl: baseUrl.trim(), apiKey: apiKey.trim() };
  }

  protected async test(): Promise<void> {
    if (this.busy() || this.form.invalid) return;
    this.busy.set('test');
    this.testFeedback.set('loading');
    this.tested.set(false);
    this.error.set('');
    const payload = this.payload();
    try {
      await this.settings.testConnection(this.data.kind, payload);
      const current = this.payload();
      this.tested.set(current.baseUrl === payload.baseUrl && current.apiKey === payload.apiKey);
      this.testFeedback.set(this.tested() ? 'success' : null);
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

  private async persist(instance: ArrInstanceSettings): Promise<string | null> {
    const { kind, index } = this.data;
    if (kind === 'Seerr') {
      const { id, baseUrl, apiKey } = instance;
      return this.settings.saveSeerrInstance({ id, baseUrl, apiKey });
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

  protected close(): void {
    if (this.canClose()) this.ref.close(this.saved());
  }

  protected async runAction(action: 'sync' | 'remove'): Promise<void> {
    const actions = this.data.actions;
    if (!actions || this.busy()) return;
    this.busy.set(action === 'remove' ? 'confirmRemoval' : action);
    try {
      if (action === 'sync') await actions.sync();
      else if (this.saved() && !this.partialSave) this.error.set(this.i18n.t('settings.push.reload'));
      else if (await actions.remove(() => this.busy.set('remove'), this.partialSave)) this.ref.close(false);
    } finally {
      this.busy.set(null);
    }
  }

  canDeactivate(): boolean {
    if (!this.canClose()) return false;
    if (this.saved()) return !this.error();

    const { name, baseUrl, apiKey } = this.form.getRawValue();
    return (
      name === this.initialValues.name &&
      baseUrl === this.initialValues.baseUrl &&
      apiKey === this.initialValues.apiKey &&
      this.enabled() === this.initiallyEnabled &&
      !(this.enabled() && this.consolidate())
    );
  }

  protected credentialsChanged(): boolean {
    const { baseUrl, apiKey } = this.form.controls;
    return baseUrl.value.trim() !== this.data.instance?.baseUrl || apiKey.value.trim() !== this.data.instance?.apiKey;
  }

  protected needsSeparateRemoval(): boolean {
    const original = this.data.instance?.baseUrl;
    return this.initiallyEnabled && this.form.controls.baseUrl.value.trim() !== original;
  }

  protected canSave(): boolean {
    return (
      !this.busy() &&
      this.form.valid &&
      (this.tested() || !this.credentialsChanged()) &&
      !this.needsConsolidation() &&
      !this.needsSeparateRemoval()
    );
  }

  private needsConsolidation(): boolean {
    return !!this.duplicates && this.enabled() && !this.consolidate();
  }

  protected async save(): Promise<void> {
    if (!this.canSave()) return;
    this.busy.set('save');
    this.error.set('');
    const instance = this.payload();
    try {
      if (!this.saved()) {
        this.savedRevision = await this.persist(instance);
        this.saved.set(true);
      }
      await this.updateWebhook();
      this.ref.close(true);
    } catch (error) {
      if (this.savedRevision && this.data.actions) await this.refreshAfterFailure(this.savedRevision);
      this.showError(error, this.i18n.t('settings.saveError'));
    } finally {
      this.busy.set(null);
    }
  }

  private async refreshAfterFailure(revision: string): Promise<void> {
    // The remote write may have succeeded before verification failed. Refresh now so
    // choosing local-only removal later never triggers a request to the integration.
    const status = await this.webhooks.get(this.data.kind, this.id).catch(() => null);
    this.partialSave = {
      revision,
      offerCleanup: !status?.reachable || status.configured || hasIncompleteWebhook(status),
    };
  }

  private async updateWebhook(): Promise<void> {
    const { kind } = this.data;
    const configure = this.enabled() && (!this.initiallyEnabled || this.credentialsChanged() || this.consolidate());
    const disable = !this.enabled() && this.initiallyEnabled;
    if (!configure && !disable) return;
    if (!this.savedRevision) throw new Error(this.i18n.t('settings.push.reload'));
    if (disable) {
      await this.webhooks.remove(kind, this.id, this.savedRevision);
      return;
    }
    const result = await this.webhooks.configure(kind, this.id, this.status, this.consolidate(), this.savedRevision);
    if (!result.configured) throw new Error(this.i18n.t('settings.push.notConfirmed'));
  }
}
