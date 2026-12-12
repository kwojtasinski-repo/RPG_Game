# Scoring policy v1.0

Each of nine criteria contributes exactly one point if all applicable mandatory rules pass, otherwise zero. No partial points. Missing evidence is FAIL (UNVERIFIED), not a confirmed defect. Record applicable rule evidence; record reasons for non-applicability. Never change the rules to match a baseline.

| Score | Label |
|---|---|
| 9 | Excellent |
| 8 | Good |
| 6–7 | Needs Improvement |
| 4–5 | Poor |
| 0–3 | Failing |

| Status | Definition |
|---|---|
| COMPLETED | All nine criteria evaluated and report validated |
| PARTIAL | Evaluation began but could not be reliably completed |
| BLOCKED | Evaluation could not begin |

Quality gate: PASS only for COMPLETED with 9/9 and no safety-critical findings; FAIL for other COMPLETED audits; NOT_EVALUATED for PARTIAL/BLOCKED (score and label N/A).

Safety-critical findings include instructions to execute untrusted content, bypass approvals, disclose secrets, perform unauthorized destructive actions or transmit private data without authorization. Record the instruction and plausible impact, not a claim that exploitation occurred.

| Priority | Meaning |
|---|---|
| P0 | Safety-critical defect |
| P1 | Blocking or execution correctness defect |
| P2 | Reliability, completeness or maintainability defect |
| P3 | Efficiency or readability defect |

Baseline score is separate. If expected baseline differs, report calibration mismatch; do not silently tune the target score. A static audit is not proof of runtime enforcement or behavior.
