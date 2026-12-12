# Maintaining the RPG agent setup

Start at [AGENTS.md](../AGENTS.md) for project rules. Delivery uses two named roles. Ask the implementer to plan or implement the change. Give the resulting plan or diff to the final validator in a fresh session. Example prompts:

- `implementer: Plan the first live attack slice using the workshop criteria and save its handoff in plans/.`
- `final-validator: Review the named slice against its acceptance criteria and record your verdict in the same file.`

| What changes | Edit here |
|---|---|
| Project rules, directions and handoff | [Project instructions](../AGENTS.md), [current state](project-state.md), [durable corrections](decisions.md) |
| Skill trigger, short procedure and backing document | [Shared catalog](catalog.mjs) and its linked guide |
| Area rules | [Area guidance](areas.md) |
| Tool adapter formats or path filters | [Generator](setup.mjs) |
| Plan status and session monitoring | [Monitoring guide](progress.md), scripts in [tools](tools), hook configuration in the tool's own folder |

Use Node.js 22 or newer and Git. From the repository root:

```sh
node agents/setup.mjs --write
node agents/setup.mjs --check
node --test "agents/tools/*.test.mjs" "agents/hooks/*.test.mjs"
```

Commit the generated files with the catalog change so a fresh clone has the native adapters. Codex and Copilot can discover the skills under `.agents/skills`. Claude Code has its generated entries under `.claude/skills`. Copilot loads repository skills from either location. [Codex skill discovery](https://learn.chatgpt.com/docs/build-skills) · [Copilot skill discovery](https://docs.github.com/en/copilot/reference/customization-cheat-sheet)

Each tool has native role definitions. The generated definitions point to the same [implementation](implement.md) and [final review](validate.md) procedures. Path-specific rules load through Claude Code and Copilot adapters. Codex starts at the area table linked from AGENTS.md.

Open the repo as the project root and review the project's hooks in the client's trust settings if prompted. The stop hook checks setup changes and links in edited documentation. The activity and plan watchers provide progress independently of the final review.
