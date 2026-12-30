# Regression playbook

Select a guard that fails for the original cause and tolerates legitimate nearby behavior.

| Failure | Preferred guard |
| --- | --- |
| Duplicate business effect, race or incorrect state | Behavioral test with an observable invariant |
| Broken visual flow | Browser interaction plus an assertion on state or rendered output |
| Invalid data | Fixture-based audit of the actual output |
| Prohibited API or explicit budget | Existing language linter, or a narrowly scoped pattern rule |
| Device-only or subjective behavior | Repeatable manual check with expected result |
| Domain constraint that cannot be tested yet | Scoped project lesson with a trigger and verification step |

1. Capture the symptom on the old code. Use a temporary copy for replay if necessary.
   Never reset a user's working tree to demonstrate a regression.
2. Observe the failure for the expected reason. A broken fixture or unavailable service
   is a different failure. Include a nearby valid case to catch overbroad guards.
3. Correct the cause and rerun the same check. Recheck after changing the guard.
4. Review any changes to the acceptance criteria. Compare the old and current configs
   using `--config` on a trusted snapshot. Inspect changes to test files and scripts too.
   Reusing a config cannot detect edited test code by itself.

## Example

A double click credits an order twice. Record one order ID, submit twice and query the
result from a new transaction. Assert one credit and the expected final balance.
A timer count cannot establish this invariant. If only a manual replay is possible,
record the actions, observed count and desired count without claiming automated coverage.

## Keeping lessons useful

When durable documentation is in scope, search the affected path and category before adding
new notes. Record the scope, symptom, cause, prevention and verification method. Merge
duplicates when maintaining the file. Once automated, point to the rule or test and mark
the note covered. Keep customer data, credentials and temporary session logs out of the repo.
