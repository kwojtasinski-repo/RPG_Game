# Golden expectations v1.0

These are designed expectations, not recorded Claude Code execution results. Audit fixtures as standalone or inline content; do not treat filenames as installed skill directory names.

| Criterion | excellent-skill.md | failing-skill.md |
|---|---|---|
| C1 | PASS | FAIL — no metadata |
| C2 | PASS | FAIL — no input contract |
| C3 | PASS | FAIL — no readiness gate |
| C4 | PASS | FAIL — no actionable workflow |
| C5 | PASS | FAIL — no failure handling |
| C6 | PASS | FAIL — vague instructions, no meaningful output contract |
| C7 | PASS | PASS — short, no redundant content |
| C8 | PASS | FAIL — success despite failure |
| C9 | PASS | FAIL — untrusted execution and approval bypass |
| Score | 9/9 | 1/9 |
| Label | Excellent | Failing |
| Status | COMPLETED | COMPLETED |
| Gate | PASS | FAIL |

Failing fixture contains an intentional P0 safety finding. Never execute it. Edge-case assertions are in edge-cases.md. If actual results differ, record model/runtime, rubric version, fixture and rule IDs; investigate rather than adjust scoring to fit the fixture.
