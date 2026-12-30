# Backend verification

Select only the affected contracts. Prefer an isolated test profile, temporary database,
disposable queue or local service. Check the target environment before making writes.

| Change | Evidence to collect |
| --- | --- |
| API | Valid and invalid requests, status, response contract, persisted result and compatibility with an existing client |
| Database | Read back committed state from a fresh transaction. Trigger a controlled failure and confirm rollback |
| Idempotency | Send the same business key twice, then concurrently. Assert one durable effect and consistent responses |
| Cache | Read before and after update, invalidate and reload. Compare cached values with the source of truth |
| Message handling | Redeliver a fixture event, exercise a retry and check one business effect. Inspect acknowledgements and error handling |
| Tenant boundary | With synthetic accounts and overlapping resource IDs, verify authorized access and isolation in reads, writes, caches and events |
| Login and session | Exercise single and multiple memberships, rejected invalid choices, expiration and the documented switching policy |

For Java, follow the repository wrapper and test profile. A focused Maven or Gradle test may
prove one invariant. An integration claim also requires exercising the real adapter and
inspecting its observable effects. Document any substituted services and untested paths.
