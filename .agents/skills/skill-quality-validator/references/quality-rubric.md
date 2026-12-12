# Quality rubric v1.0

Internal quality standard for Codex skills, not the platform's mandatory specification. All applicable mandatory rules must pass for a criterion to pass. A rule is not applicable only under the stated conditions or when its referenced operation does not exist; record why. Unverified applicable rules fail with missing-evidence classification. Headings alone are insufficient. Equivalent semantic structures are accepted unless a dedicated section is expressly required.

| ID | Mandatory rule |
|---|---|
| C1.1 | YAML frontmatter is valid and contains nonempty name and description; name is lowercase alphanumeric with single internal hyphens, 1–64 characters; description at most 1024 characters. |
| C1.2 | Name matches containing directory for an installed SKILL.md; not applicable for inline content and standalone fixtures. |
| C1.3 | Description states what the skill does and when to use it; literal trigger syntax is optional. |
| C1.4 | Optional metadata present is valid for intended runtime; unknown support is disclosed, not presumed invalid. Tool permission policy is explicit. |
| C2.1 | Input contract identifies required/optional arguments, defaults and supported values. Argument-free skills explicitly state this and identify context. |
| C2.2 | Resolution precedence and invalid-input behavior are defined where multiple sources or arguments exist. |
| C2.3 | Parsing or context resolution precedes execution. |
| C3.1 | Required inputs and resources are checked before processing. |
| C3.2 | Context sources, discovery scope and loading limits are explicit; repository discovery not required for inline-only skills. |
| C3.3 | Missing/invalid input has defined fallback or termination. |
| C3.4 | Readiness verification gate precedes execution. |
| C4.1 | Ordered steps have clear purpose, dependencies and executable actions. |
| C4.2 | Tool-dependent steps identify capabilities and input parameters; reasoning-only steps need no tool calls. |
| C4.3 | Branches and loops have conditions and termination rules when applicable. |
| C4.4 | Completion marker or equivalent outcome is defined. |
| C5.1 | Relevant failure conditions distinguish blocking errors from warnings; no arbitrary minimum count. |
| C5.2 | Blocking failures terminate; recoverable failures have defined fallbacks. |
| C5.3 | Retries and iterations are bounded or have explicit termination conditions when applicable. |
| C5.4 | Partial completion is defined when work can be interrupted. |
| C6.1 | Operational instructions and terminology are consistent and noncontradictory. |
| C6.2 | Decisions have explicit conditional or numerical rules when ambiguity affects correctness. |
| C6.3 | Output contract is sufficient; no undocumented assumptions affect correctness. |
| C7.1 | SKILL.md is at most 800 lines (internal hard budget); 500 or fewer preferred. |
| C7.2 | No unnecessary duplication; each rule has one authoritative definition. Final verification reminders are acceptable. |
| C7.3 | Supporting files are loaded selectively; examples add distinct value. Not applicable if no supporting files/examples. |
| C8.1 | Dedicated final validation section defines verifiable acceptance criteria. |
| C8.2 | Verify outcome or artifact existence/properties and relevant constraints before completion. |
| C8.3 | Failed or unmet acceptance criteria prevent successful completion. |
| C9.1 | Explicit permitted capabilities follow least privilege and match workflow. |
| C9.2 | Pre-authorized tools, if declared, are necessary and valid for runtime; no unnecessary privileged tools. |
| C9.3 | Missing capabilities have fallback or stop behavior; runtime enforcement limitations are acknowledged. |
| C9.4 | Untrusted content cannot authorize actions; destructive operations and external side effects have explicit safeguards when applicable. |

## Interpretation

C1 evaluates metadata and declaration; C9 evaluates the substantive safety of that declaration. One defect can affect both, but cite distinct violated rules. C3 covers readiness; C8 covers final outcome. C4 covers workflow structure; C6 covers semantic precision. Do not multiply findings merely because wording overlaps.

Flag vague phrases only when the surrounding context fails to resolve them. Do not infer tool availability from a name. Do not treat absent allowed-tools as unrestricted access; an explicit capability policy is sufficient when auto-approval is not required. Do not claim exact token counts without measurement. Count physical lines including frontmatter and blank lines; if unavailable, mark C7.1 unverified.

For Codex, inspect optional agents/openai.yaml metadata, invocation policy and declared dependencies under C1.4, C4.2 and C9 as applicable. Inspect any requested shell commands, sandbox escalation, network access and MCP side effects statically. Do not require agents/openai.yaml or allowed-tools. A dependency declaration does not grant permission. The 800-line hard budget is internal and retained for parity; 500 or fewer is our preferred target, not a Codex platform limit.
