# Report contract v1.0

Skill: {name}
Path: {path or inline}
Scope: PROJECT | PERSONAL | EXPLICIT | INLINE
Runtime: CLI | IDE | DESKTOP | CLOUD | EXEC | UNKNOWN
Lines: {count or unknown}
Rubric: 1.0
Score: {n}/9 or N/A
Label: {label or N/A}
Calibration: {not requested, result, mismatch or unavailable}

## Results

| # | Criterion | Result |
|---|---|---|
| 1 | Frontmatter | PASS/FAIL |
| 2 | Argument Parsing | PASS/FAIL |
| 3 | Validate Input & Load Context | PASS/FAIL |
| 4 | Workflow Structure | PASS/FAIL |
| 5 | Error Handling | PASS/FAIL |
| 6 | Precision | PASS/FAIL |
| 7 | Token Economy | PASS/FAIL |
| 8 | Completion Validation | PASS/FAIL |
| 9 | Tool Permission Safety | PASS/FAIL |

For incomplete audits mark unevaluated criteria NOT_EVALUATED; do not assign a definitive score.

## Findings

For each failure: criterion and rule ID, priority, evidence (section/line or short excerpt), classification CONFIRMED or UNVERIFIED, issue, impact, concrete recommendation. Detailed mode includes evidence for every mandatory rule and non-applicability rationale. Standard includes every failed criterion. Summary includes all failed criteria with concise reasons and corrections. All modes retain safety findings.

## Safety Findings

List each safety-critical issue and containment recommendation, or state none identified within audited scope.

## Limitations

State missing context, runtime uncertainty, calibration mismatches, and static-only audit scope.

## Completion Marker

Status: COMPLETED | PARTIAL | BLOCKED
Skill: {name or unknown}
Score: {n}/9 or N/A
Quality gate: PASS | FAIL | NOT_EVALUATED
Safety findings: {count or unknown}
Modified files: 0
Next action: {action}
