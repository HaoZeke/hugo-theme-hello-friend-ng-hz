## Summary

<!-- Explain WHAT changed and WHY. Link issues/ADRs if applicable. -->

## Type of Change

- [ ] `feat` (new feature)
- [ ] `fix` (bug fix)
- [ ] `security` (vulnerability fix / hardening)
- [ ] `perf` / `refactor` / `docs` / `test` / `build` / `ci` / `chore`
- [ ] Breaking change (`!` / `BREAKING CHANGE:` footer)

## Verification & Self-Review

- [ ] Self-reviewed full `git diff` (Complexity, Comprehensibility, Risk/Rollback, Robustness, Verifiability)
- [ ] Conventional Commits verified (`cog check --from-latest-tag --ignore-merge-commits`)
- [ ] Formatting & lints pass (`cargo fmt`/`clippy`, `ruff`, etc.)
- [ ] Unit / integration / policy tests pass (non-tautological invariants verified)
- [ ] No secrets, hardcoded tokens, or `:latest` image tags introduced
- [ ] Docs / `README.md` / `CHANGELOG.md` / ADR updated where applicable
