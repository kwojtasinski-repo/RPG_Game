# Implement a planned slice

For a planning request, follow the [planning procedure](plan.md). For a small fix, inspect the current diff and relevant entry point, make the change, then hand the diff and check results to the final validator. For a planned implementation, read the named plan, inspect the diff and resume at the first incomplete step. If a target has moved, trace the current caller and update the plan. Surface a material change to scope or player behavior with the affected acceptance criterion.

Use the existing test level that exercises the change. For example, an encounter calculation can be exercised in the V2 tests. A change to the live attack path needs evidence from the handler or transport that actually calls the changed code. Select the corresponding [verification commands](verification.md).

Update the [plan header](progress.md) and check off each step as its outcome becomes observable. Record actual commands, results, blockers and the next step. Set `READY_FOR_VALIDATION` and hand the same file directly to the final validator. Keep the verdict section for that independent session.
