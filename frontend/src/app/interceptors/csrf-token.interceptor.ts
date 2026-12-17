import { HttpErrorResponse, HttpEvent, HttpHandlerFn, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, Observable, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const csrfTokenInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> => {
  if (!req.url.startsWith('/api/') || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return next(req);
  }

  const authService = inject(AuthService);

  function send(canRetry: boolean): Observable<HttpEvent<unknown>> {
    return from(authService.csrfTokenAsync()).pipe(
      switchMap((token) =>
        next(req.clone({ setHeaders: { 'X-XSRF-TOKEN': token } })).pipe(
          catchError((error: unknown) => {
            // Only ApiAntiforgeryMiddleware returns this code, before the endpoint runs.
            if (error instanceof HttpErrorResponse && error.status === 400 && error.error?.code === 'invalid_request_verification_token') {
              if (authService.invalidateCsrfToken(token) && canRetry) return send(false);
            }
            return throwError(() => error);
          }),
        ),
      ),
    );
  }

  return send(true);
};
