# Contributing

1. Open an issue before large changes so the approach can be agreed first.
2. Keep every file under 600 lines (`python scripts/validation/check_file_lengths.py`).
3. Backend: `pytest` and `ruff check .` must pass. Changes to approvals, the worker or Flagsmith
   writes need tests for the failure cases (drift, partial failure, self-approval), not only the
   happy path.
4. Frontend: `npm run lint && npm run typecheck && npm test && npm run build`. Follow
   `docs/design/design-system.md`; never present unknown health as healthy or fixture data as live.
5. No secrets, credentials or personal details in code, docs, fixtures or commit messages.
6. Report security issues privately through the repository's security advisory feature.
