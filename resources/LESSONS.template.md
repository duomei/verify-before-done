# Engineering lessons

Search by scope and category before editing. Prefer an executable regression test.
Keep only reusable lessons. Use active, covered or retired to track applicability.

<!-- Example
### L-001 · Duplicate order credit
- Scope: orders/ledger · Category: idempotency · Status: covered
- Symptom and cause: A repeated delivery credited one order twice because the event key was ignored.
- Prevention: Apply the business key inside the ledger transaction.
- Verify: Replay the same event twice in the ledger integration test and assert a single credit.
-->
