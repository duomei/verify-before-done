# Guard runner

Use Node.js 22.20+ or 24.8+ on a maintained release. No npm install is needed.
Set `SKILL_DIR` to this skill's directory and `PROJECT` to the directory to verify.

```sh
node "$SKILL_DIR/scripts/init_verify.mjs" "$PROJECT"
node "$SKILL_DIR/scripts/check_guards.mjs" "$PROJECT" --json
node "$SKILL_DIR/scripts/check_guards.mjs" "$PROJECT" --dry-run
```

Initialization fills gaps and preserves existing files. `--force` resets all three files
including lessons. Do not use it for upgrades. Merge template changes into local rules
after reviewing them. The runner reads `.verify/guard-rules.json` by default. When
`.verify` is absent it uses the bundled template. A partially initialized project
missing its config is an error. An explicit `--config PATH` overrides both choices.
The target defaults to the current working directory. Config paths are relative to the
caller's working directory. Required files, patterns and commands use the target root.

## Example configuration

```json
{
  "requiredFiles": ["src/main.js"],
  "ignoreDirs": ["generated"],
  "patternRules": [
    {
      "id": "timer-budget",
      "pattern": "\\bsetTimeout\\s*\\(",
      "scope": "javascript",
      "extensions": [".js", ".html"],
      "include": ["src/**"],
      "exclude": ["**/vendor/**"],
      "maxCount": 3,
      "severity": "warn",
      "message": "Review new timers and prefer an event-driven transition."
    }
  ],
  "commands": [
    { "id": "unit", "cmd": "node --test", "timeoutMs": 120000 }
  ]
}
```

- Give patterns and commands unique, non-empty `id` values. Severity is `error` by default
  or `warn`. `description` and `message` are optional strings. Unknown fields, empty
  configurations and invalid regular expressions exit with code 2.
- `requiredFiles` contains exact relative file names using forward slashes. Directories,
  parent traversals and links cannot satisfy a file check.
- `ignoreDirs` adds directory names to the built-in ignores in `scripts/scan.mjs`.
  The scanner skips installed skill folders under `.agents`, `.claude`, `.codex` and `.cursor`,
  and does not follow symlinks. Check the real target explicitly when links matter.
- `pattern` is a JavaScript regular expression string. Remember JSON escaping. Optional
  `flags` accepts g, i, m, s or u. Global matching is automatic. `maxCount` is a
  non-negative total across matching files and defaults to zero. Samples show up to eight locations.
- `extensions` requires leading dots and is case-insensitive. Without it all files are candidates.
  `include` and `exclude` use Node's POSIX glob matching against root-relative paths.
  `excludePaths` retains substring matching for legacy literal entries. Its wildcard patterns
  can also match below the root. Prefer `exclude` for new configurations.
- `scope` defaults to `text`. The `javascript` filter masks ordinary comments and quoted
  strings and inspects inline script blocks in HTML, Vue and Svelte. This heuristic can
  misread regex literals, complex templates, JSX, malformed markup or unusual script types.
  Prefer the project's parser-based linter for language guarantees.
- `maxFileBytes` defaults to 2 MiB, adjustable up to 64 MiB. Oversized, binary, invalid UTF-8
  or unreadable candidate files block a clean result. The static scan has a 60-second limit.
  Review up to 20 input issues in `issues` and the total in `issueCount`.
- `commands` run serially only with `--allow-commands`. Each needs an `id` and a shell
  command string `cmd`. `timeoutMs` defaults to 120000 and can range from 1 to 3600000.
  Output beyond the child-process buffer limit or interrupted execution blocks verification.
  Regular reports omit command output. Investigate failures in a trusted local environment.

Direct `node --test` commands require a readable spec or TAP summary and at least one
passing test. Zero tests, an entirely skipped suite or an unreadable summary return
BLOCKED when the process exits zero. Add `"testRunner": "node"` to a command entry
for a wrapper that prints a Node summary. Coverage tables and trailing log lines are
allowed within the command output limit. Only the last summary is considered. If its
counts are incomplete or inconsistent, the runner does not reuse an earlier result.
Use separate command entries for independent suites. The report includes
`tests.total`, `passed`, `failed`, `skipped`, `todo` and `cancelled` inside the command result.
Other runners use exit status only. Check actual test selection and counts separately.

## Trust and reporting

Use a trusted runner and inspect the project configuration and scripts before running them.
`--dry-run` prints the command strings without executing them, even with `--allow-commands`.
Avoid embedding secrets in command strings. Preview output can contain sensitive text.
The opt-in executes the configured shell with the caller's permissions and environment.
It provides no sandbox. A timeout is not a guarantee that a process tree stops.
Never auto-enable it for untrusted pull requests. Do not trust a checkout to define its own
release policy. Run a known-good runner with a separately maintained `--config` and compare
changes to underlying tests and scripts as well.

| Exit | Overall status | Meaning |
| --- | --- | --- |
| 0 | PASS | Applicable checks completed within policy. Non-strict warnings may remain |
| 1 | FAIL | An error-level check failed, or `--strict` promoted a warning |
| 2 | INVALID | Invalid arguments, missing explicit config, or malformed rules |
| 3 | BLOCKED | Incomplete coverage, command not authorized, no applicable checks or a preview |

A confirmed failure takes precedence over a simultaneous blockage. Per-check `status`
is PASS, FAIL, SKIPPED or BLOCKED. Non-strict warnings are failed checks with severity
`warn`. Inspect `warnings`, `blocked` and `issues` in addition to the overall exit code.
`filesFound` counts files discovered outside ignored directories. `filesScanned` counts
distinct files read as text for patterns. `filesChecked` is per pattern. File-existence
and command checks do not contribute to scan counts. A skipped rule is never counted as
passed. `--json` emits one JSON document for a verification run, including input errors.
