import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { ScheduledTaskService } from '../services/scheduled-task.service';
import { authSessionInterceptor } from './auth-session.interceptor';
import { csrfTokenInterceptor } from './csrf-token.interceptor';

describe('CSRF token handling', () => {
  const csrfUrl = '/api/auth/csrf';
  const syncUrl = '/api/settings/tasks/arrDataSync/run';
  const invalidToken = { code: 'invalid_request_verification_token', title: 'Invalid token' };
  const badRequest = { status: 400, statusText: 'Bad Request' };
  let http: HttpTestingController;
  let tasks: ScheduledTaskService;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([csrfTokenInterceptor, authSessionInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    tasks = TestBed.inject(ScheduledTaskService);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    document.cookie = 'XSRF-TOKEN=; path=/; max-age=0';
    http.verify();
  });

  function issueToken(value: string) {
    document.cookie = 'XSRF-TOKEN=' + value + '; path=/';
    http.expectOne(csrfUrl).flush(null, { status: 204, statusText: 'No Content' });
  }

  async function expectRun(token: string) {
    const run = await vi.waitFor(() => http.expectOne({ method: 'POST', url: syncUrl }));
    expect(run.request.headers.get('X-XSRF-TOKEN')).toBe(token);
    expect(run.request.body).toBeNull();
    return run;
  }

  it('renews a rejected token once and finishes the same ARR sync action', async () => {
    const pending = tasks.run('arrDataSync');
    issueToken('old');
    (await expectRun('old')).flush(invalidToken, badRequest);
    expect(tasks.states()['arrDataSync'].running).toBe(true);
    issueToken('new');
    (await expectRun('new')).flush({ taskKey: 'arrDataSync' });
    await pending;
    expect(tasks.states()['arrDataSync']).toMatchObject({ running: false, success: true, error: null });
    expect(await auth.csrfTokenAsync()).toBe('new');
  });

  it('stops after the second rejection and discards the rejected token', async () => {
    const result = tasks.run('arrDataSync').catch((error: Error) => error);
    issueToken('old');
    (await expectRun('old')).flush(invalidToken, badRequest);
    issueToken('new');
    (await expectRun('new')).flush(invalidToken, badRequest);
    await expect(result).resolves.toMatchObject({ message: 'Invalid token' });
    http.expectNone(syncUrl);
    const fresh = auth.csrfTokenAsync();
    issueToken('fresh');
    expect(await fresh).toBe('fresh');
  });

  it('does not repeat a task after a validation failure', async () => {
    const result = tasks.run('arrDataSync').catch((error: Error) => error);
    issueToken('valid');
    (await expectRun('valid')).flush({ code: 'validation_failed', title: 'Invalid schedule' }, badRequest);
    await expect(result).resolves.toMatchObject({ message: 'Invalid schedule' });
  });

  it('refreshes a token changed in another tab before posting', async () => {
    const first = auth.csrfTokenAsync();
    issueToken('old');
    await first;
    document.cookie = 'XSRF-TOKEN=other; path=/';
    const pending = tasks.run('arrDataSync');
    issueToken('current');
    (await expectRun('current')).flush({ taskKey: 'arrDataSync' });
    await pending;
    expect(await auth.csrfTokenAsync()).toBe('current');
  });

  it('never retries an ambiguous task failure', async () => {
    const result = tasks.run('arrDataSync').catch((error: Error) => error);
    issueToken('valid');
    (await expectRun('valid')).flush(invalidToken, { status: 504, statusText: 'Gateway Timeout' });
    await expect(result).resolves.toMatchObject({ message: 'Invalid token' });
    http.expectNone(csrfUrl);
    http.expectNone(syncUrl);
  });

  it('does not retry after a session change while a task request was pending', async () => {
    const result = tasks.run('arrDataSync').catch((error: Error) => error);
    issueToken('old');
    const run = await expectRun('old');
    auth.handleSessionExpired();
    run.flush(invalidToken, badRequest);
    await expect(result).resolves.toMatchObject({ message: 'Invalid token' });
    http.expectNone(csrfUrl);
  });

  it('does not submit a task when the session changes during token issuance', async () => {
    const pending = tasks.run('arrDataSync');
    auth.handleSessionExpired();
    issueToken('outdated');
    await expect(pending).rejects.toThrow();
    http.expectNone(syncUrl);
  });

  it('keeps task requests unsent if token issuance fails and allows a later attempt', async () => {
    const pending = tasks.run('arrDataSync');
    http.expectOne(csrfUrl).flush({}, { status: 503, statusText: 'Unavailable' });
    await expect(pending).rejects.toThrow();
    http.expectNone(syncUrl);
    const fresh = auth.csrfTokenAsync();
    issueToken('available');
    expect(await fresh).toBe('available');
  });

  it('shares one bootstrap across concurrent requests', async () => {
    const first = auth.csrfTokenAsync();
    const second = auth.csrfTokenAsync();
    issueToken('shared');
    expect(await Promise.all([first, second])).toEqual(['shared', 'shared']);
  });

  it('does not send an unverified mutation or cache a missing cookie', async () => {
    document.cookie = 'XSRF-TOKEN=; path=/; max-age=0';
    const client = TestBed.inject(HttpClient);
    const pending = firstValueFrom(client.post(syncUrl, null));
    http.expectOne(csrfUrl).flush(null);
    await expect(pending).rejects.toThrow();
    http.expectNone(syncUrl);
    const fresh = auth.csrfTokenAsync();
    issueToken('available');
    expect(await fresh).toBe('available');
  });
});
