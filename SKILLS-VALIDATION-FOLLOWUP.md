# Skills validation at next development activity

Status: deferred by owner on 2026-12-15. This is a human-readable checklist, not agent instructions or a CI change.

The shared validator is already wired (PR #137). Its workflow-only run did not validate content. On the next eligible Markdown change, confirm a nonzero count and keep build, Playwright and previews separate.

- When the next normal development task starts, review which local skills and agents actually apply. Keep defaults unchanged. If comparing guidance, use identical inputs and acceptance criteria; distinguish guidance review from application tests.
- For docs CI, inspect existing workflows and derive a narrow allowlist from tracked files. Do not install or enable a new workflow just for this reminder. If a shared caller is already present, verify an eligible Markdown file produced a nonzero count on the exact PR head. A workflow-only run proves wiring only.
- Verify mixed changes still follow ordinary review and keep all required checks. Record the PR, head SHA, paths covered, results and limitations. If coverage or readiness has not been shown, leave adoption deferred.
