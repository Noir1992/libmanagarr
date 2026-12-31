# Contributing to LibManagarr

## Local development

Prerequisites: .NET 10 SDK and Node.js 26 (npm 11).

### Backend

```bash
dotnet run --project backend/LibManagarr.Api
```

The API listens on `http://localhost:5072` (profile `http` in
`Properties/launchSettings.json`, `ASPNETCORE_ENVIRONMENT=Development`).

### Frontend

```bash
cd frontend
npm ci
npm start
```

The dev server runs on `http://localhost:4200` and proxies `/api` to the backend via
`proxy.conf.json`. On the first start the UI redirects to the setup screen that creates the
single admin account.

Without `LIBMANAGARR_CONFIG_DIR` set, config and cache fall back to the `data` folder below the
content root, so a local run needs no extra setup.

### Windows note

Developing the symlink feature on Windows also needs the symlink privilege (elevated terminal or
Developer Mode); without it, file symlinks cannot be created and real-filesystem tests report that
they did not execute their link assertions.

## Tests

```bash
dotnet test backend/LibManagarr.Backend.sln   # backend unit tests
cd frontend
npx playwright install chromium --only-shell
npm run test:ci                # frontend unit tests (Vitest, headless Chromium)
```

End-to-end tests live in `tests/e2e`. For the local ARR webhook/download checks,
run these commands from the repository root:

```bash
npm --prefix tests/e2e run test:arr:check   # check prerequisites without starting tests
npm --prefix tests/e2e run test:arr         # extended ARR probe, then browser/restore tests
```

One-time setup, individual test commands and diagnostics are documented in the
[E2E README](tests/e2e/README.md#local-arr-webhook-and-download-tests).

## Local CI

From the repository root, use Git, the SDK and Node.js prerequisites above, npm with
`npx`, and Docker with Compose for E2E. Allow downloads for dependencies, Chromium and
container images. The script runs checks on a snapshot that includes uncommitted source
files and excludes ignored dependencies.

On Windows, run the launcher inside WSL with the prerequisites available there.
It looks for Git at fixed Unix paths, so a native Windows Git installation on
`PATH` is insufficient.

Before a full run or an `e2e` run, clear any image override with `unset E2E_APP_IMAGE`.
If set, the runner skips the application build and tests the named image, which
may contain older code. Use the override only for deliberate image reuse in
[direct E2E runs](tests/e2e/README.md#running-locally-windows-and-linux).

```bash
node scripts/ci-local.mjs           # all groups
node scripts/ci-local.mjs backend   # Release build and .NET tests with OpenCover
node scripts/ci-local.mjs frontend  # clean install, lint, formatting, Chromium coverage and production build
node scripts/ci-local.mjs infra     # E2E tooling tests, types, lint and formatting
node scripts/ci-local.mjs e2e       # full browser suite against the candidate image
```

Combine groups as needed, for example `node scripts/ci-local.mjs frontend infra`.
Wait for completion and read `tmp/ci/summary.txt` first. For failures, inspect the named
logs in the run directory, fix the cause and repeat the affected groups.
[README screenshot generation](#readme-screenshots) is a separate step.

### Keep a backend coverage report

Local CI removes its temporary snapshot, including the OpenCover report. To keep
a report for review, run this command from the repository root.

```bash
dotnet test backend/LibManagarr.Backend.sln -c Release \
  --results-directory tmp/coverage/backend --collect:"XPlat Code Coverage" \
  -- DataCollectionRunSettings.DataCollectors.DataCollector.Configuration.Format=opencover
```

Open the latest `tmp/coverage/backend/<run-id>/coverage.opencover.xml`.

## Pull requests

1. Add tests for changed behavior and failure paths. Review new files and run
   `git diff --check origin/main` against the intended base, adjusting the branch if needed.
2. Run the full local CI command on the final changes. For UI changes, regenerate and
   review the relevant screenshots separately.
3. Check changed executable lines and branch outcomes against the base using OpenCover
   and frontend LCOV. Confirm changed frontend files appear in
   `frontend/coverage/libmanagarr/lcov.info` after a direct `npm run test:cov` in
   `frontend`. Playwright E2E tests do not contribute to this report.
4. Describe the change and verification in the PR. Check GitHub Actions and any
   SonarQube Cloud analysis for the pushed commit. For follow-up fixes, rerun
   affected checks and review coverage again.

CI skips the SonarQube scanner for pull requests from forks. Include local
coverage results in the PR so maintainers can review them. Maintainers should
verify the quality gate when the changes run in a trusted branch of this repository.

The SonarQube Cloud gate for new code requires at least 80% coverage, at most 3%
duplicated lines, A ratings for reliability, security and maintainability, and review
of every new security hotspot. GitHub Actions runs the authoritative analysis.

## README screenshots

Run these commands from the repository root. The first three commands
prepare the frontend and Playwright's Chromium browser. Repeat `npm run screenshots` from
`frontend` whenever the UI changes.

```bash
cd frontend
npm ci
npx playwright install chromium --only-shell
npm run screenshots
```

The script builds the Angular app and serves the build directly to Chromium through Playwright.
It captures each desktop and mobile view in dark and light mode using a fixed clock,
English labels and sample API responses from
[`screenshot-data.mjs`](frontend/scripts/screenshot-data.mjs). Posters come from
`tests/e2e/seeds/baseline.tar.gz`. The capture runs without a backend, Docker or credentials.

Review the PNGs in [docs/screenshots](docs/screenshots) before committing them. Each device
folder contains matching `dark` and `light` subfolders. Desktop images
are 1920 × 1080 pixels. The poster grid uses a 1280 × 720 viewport at 1.5× scale to fit the five
sample titles in one row. Mobile images use a 390 × 844 viewport. To add a view, extend
`views` in [`screenshots.mjs`](frontend/scripts/screenshots.mjs) and add both theme variants
to the Desktop and Mobile sections of the [README gallery](README.md#screenshots), dark first.

## Lint and formatting

```bash
cd frontend
npm run lint
npx prettier --check <changed files>
```

CI runs `npm run lint` and `npx prettier --check .` inside `frontend/`; a formatting finding fails
the build. Format changed files with `npx prettier --write <changed files>` before committing.

## Continuous integration

On every pull request and every merge to `main`, CI runs the backend tests, the frontend tests
(including lint and the Prettier check) and the end-to-end suite. A green merge to `main` additionally
publishes the `edge` image and a `sha-<short>` tag to GHCR.
The [release workflow](.github/workflows/release.yml) checks for successful main CI on
the release commit, builds a versioned image and runs a smoke test before publishing.
Only stable releases update `latest`.

## Repository layout

| Path                 | Contents                                       |
| -------------------- | ---------------------------------------------- |
| `backend/`           | ASP.NET Core (.NET 10) API, services and tests |
| `frontend/`          | Angular 22 + Angular Material single-page app  |
| `tests/`             | End-to-end tests                               |
| `scripts/`           | Local CI and ARR integration checks            |
| `docs/`              | Setup guides, technical notes and screenshots  |
| `.github/workflows/` | CI, E2E verification and releases              |

See [localized media titles](docs/localized-media-titles.md) for language selection,
cache behavior and test coverage.
