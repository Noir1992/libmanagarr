## Local CI

When local CI is requested, run `node scripts/ci-local.mjs` from the repository root and wait for completion.
Read `tmp/ci/summary.txt` first. For failures, inspect only the relevant excerpts from the named logs.
For targeted checks, the script accepts `backend`, `frontend`, `infra` and `e2e` as group arguments.

## Code quality before a pull request

Before creating a PR, check the full diff against the target branch with `git diff --check origin/main` (adjust for a different base), review new files and run the complete local CI command above on the final changes. For follow-up fixes to an existing PR, rerun the affected checks and verify new-code coverage. Read the summary first, fix failures and rerun affected checks. Check the current workflows in `.github/workflows/ci.yml` and `.github/workflows/e2e.yml` for changes to these requirements.

- Backend checks include the Release build and all .NET tests with OpenCover coverage.
- Frontend checks include a clean install, Angular lint, Prettier, Chromium tests with coverage, the production build and screenshot tests. Verify the LCOV report includes the changed production files.
- Test infrastructure checks include the E2E tooling tests, TypeScript type check, ESLint and Prettier. Run the full E2E suite against the candidate image.
- Review new code for bugs, vulnerabilities, maintainability issues, security hotspots and duplication. Check **new-code coverage** against the target branch using the changed executable lines and branch outcomes in the coverage reports. Passing tests and project-wide coverage alone do not establish this. Add tests for changed logic, including failure paths. Playwright E2E tests do not contribute to the frontend LCOV report.
- The current SonarQube Cloud gate requires at least 80% new-code coverage, at most 3% duplicated lines, A ratings for reliability, security and maintainability, and 100% of new security hotspots reviewed. Fix issues without weakening checks or excluding code from analysis.

Resolve local failures before opening the PR. Report any checks that cannot run locally. The authoritative SonarQube Cloud analysis runs in GitHub Actions. After opening or updating the PR, verify the checks and quality gate for the pushed commit, address failures and recheck. Keep this local `AGENTS.md` out of commits.

## Keep context small

- Start with focused searches and diff summaries. Read only relevant sections, reuse prior findings, and reread when something changed or needs verification.
- Filter and cap verbose command output before it enters the conversation. Save full logs locally when useful. Read summaries first, then relevant failure excerpts.
- For PR reviews, focus on new or unresolved findings. Extract the file, line and actionable text. Strip HTML, boilerplate and repeated bot summaries.
- Wait for long jobs without streaming logs or repeatedly fetching unchanged output. Preserve requested test coverage and verification.
- When switching topics in a long session, offer a brief handoff for a fresh session if useful. Keep the current task moving.
