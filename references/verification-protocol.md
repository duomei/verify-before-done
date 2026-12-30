# Evidence by scope

Choose checks that can actually falsify the acceptance condition. Record the initial
failure, target environment and tested revision when useful. Never change a production
system or use real customer data to prove a fix without appropriate authorization.

## Four layers

1. **Static checks.** Review changed files. For configured projects run the guard runner.
   Inspect matched file counts, active config, ignored links and blocked inputs.
   A default rule with zero applicable files cannot establish that a project is clean.
2. **Build and tests.** Use the project's existing build, type checker, lint and relevant
   tests. Prefer a targeted suite for Standard and add affected full suites for Strict.
   A process exiting successfully with zero tests selected is insufficient.
3. **Runtime.** Exercise the feature from a real entry point. A build cannot demonstrate a
   visual result, and a mocked dependency cannot establish external integration.
4. **Evidence.** Record enough for someone else to reproduce the result. Include
   commands, exit status, observed versus expected behavior and any omitted checks.
   Give the location of shareable evidence when available. Remove secrets and personal data.

For Lite, use the smallest combination that demonstrates the change. For Standard and Strict,
account for each applicable layer. Treat unavailable infrastructure as blocked. Mark genuinely
irrelevant checks as skipped with the reason. Never hide a relevant gap in a total pass count.

## Pick the relevant runtime

- **Web or H5.** Open the real dev server or build. Verify affected viewport sizes, visible
  content, safe areas, fonts, console errors, failed core requests and the critical interaction.
  Check rapid actions, refresh or restoration when relevant. Record viewport, state before and
  after, and a screenshot or recording for visual claims. If capture is unavailable, describe
  the observed state and limitation. Static markup alone cannot verify a UI change.
- **Native mobile.** Use the target device or emulator. Exercise launch, permission denial,
  background/resume and rotation if affected. State the OS and device. An emulator result
  only covers that environment.
- **API, database, messaging or multi-tenant service.** Use the [backend checklist](verification-backend.md).
- **CLI and media.** Run the actual executable in a temporary directory on a representative
  fixture. Check exit code, streams and the output itself. Parse structured output or inspect
  media duration, dimensions and streams. Include invalid input and repeat runs when relevant.
- **Data jobs.** Check schema, row counts, unique keys, referential integrity, null handling and
  boundary values against a known fixture. Compare actual outputs to independently computed
  expectations. For replays verify no duplicates or double-counted aggregates.

## Final check

Review the final diff. Ensure a newly added regression test was run and current evidence
matches the delivered code. Report a partial outcome when required proof is unavailable.
A warning is still a warning even when non-strict policy permits it.
