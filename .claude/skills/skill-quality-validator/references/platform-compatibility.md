# Claude Code runtime compatibility

Discovery is deliberately limited to `.claude/skills/` under the project root and `~/.claude/skills/` (or a reliably known custom CLAUDE_CONFIG_DIR skills root). Project-first is the validator's audit policy, not Claude Code native name precedence. Enterprise, plugin, nested project, added-directory and synced skills may be audited by explicit authorized path or inline content; no automatic search of those scopes. Never invoke a target to locate it.

| Runtime | Discovery notes | Tool policy |
|---|---|---|
| CLI | Project and personal roots when accessible | Read, Glob, Grep, AskUserQuestion |
| IDE | Active Claude Code project and accessible personal root | Same capabilities when exposed |
| Desktop | Active Code session roots when accessible | Respect session permissions |
| Cloud | Remote project; do not assume local personal files exist | Use exposed read-only capabilities |
| Unknown | Only confirmed accessible roots | Disclose missing capability evidence |

Use Read(file_path), Glob(pattern, path), Grep(pattern, path) and AskUserQuestion when available. If questions are unavailable, ask in plain chat. Never substitute shell commands for file discovery. Respect permission denials; do not change settings or approval modes.

Claude Code supports `$ARGUMENTS` and `${CLAUDE_SKILL_DIR}` / `${CLAUDE_PROJECT_DIR}` substitutions. `argument-hint` describes invocation syntax but does not parse flags. Resolve trusted references from the validator directory, never the target directory.

Core rubric metadata: name and description are required by this internal policy even when Claude Code can infer defaults. Validate optional fields against the intended Claude Code version, including allowed-tools, argument-hint, user-invocable, disable-model-invocation, context, agent, hooks and model. Do not assume unknown metadata is invalid without evidence. Inspect dynamic shell injection and hooks statically; never trigger them during audit.

`allowed-tools` pre-approves specified tools while the skill is active, subject to applicable permission policy; it is not a denylist or a sandbox. This validator declares only read/search/question tools and explicitly forbids mutation, shell and external actions. A target without allowed-tools can still pass when its permitted-capabilities policy is explicit. Do not claim runtime enforcement from static text alone.

Official maintenance references (no network calls during audit):
- https://code.claude.com/docs/en/skills
- https://code.claude.com/docs/en/permissions
- https://code.claude.com/docs/en/settings

Reviewed 2026-11-27. Runtime execution not tested.
