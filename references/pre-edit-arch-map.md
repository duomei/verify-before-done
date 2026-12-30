# Pre-edit architecture map

Trace one failing input or representative action before touching unfamiliar logic.

1. Find the entry point and lifecycle, including cleanup and retries.
2. Identify the owner of the state and any derived caches.
3. Follow input through mutation to the visible result or durable write.
4. Read relevant project constraints, earlier lessons, tests and verification rules.
5. Identify affected interfaces, side effects and adjacent flows at risk.

For a race or duplicate action, determine which operations may overlap and which side
effect should occur exactly once. Prefer a small reproducer over a speculative timeout.
A short mental map is sufficient unless the user needs an architecture explanation.
