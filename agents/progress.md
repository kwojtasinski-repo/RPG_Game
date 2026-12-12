# Monitoring a plan

The implementer keeps four lines above the first blank line in `plans/NN-topic-implementation.md`. Use the [template](../plans/template.md). Set `Status: IN_PROGRESS` when starting, `Now:` to the current action, `Progress: N/M done` after finishing a step, and `Blockers:` to the dependency or `none`. At handoff set `READY_FOR_VALIDATION`. Only the final validator records the verdict.

## When you delegate

Use the plan path in the handoff so another session can resume it. For a live view in a second terminal at the repo root, run:

```sh
node agents/tools/watch-progress.mjs
```

With one active plan it selects it automatically. For multiple plans pass the path explicitly. The watcher reports header changes and ends on handoff. For bounded polling add `--wait --timeout-s 45 --idle-min 10`. Exit codes 10 to 14 mean changed, blocked, ready for review, idle and timeout respectively. For Claude subagent usage add `--subagents`.

## Session activity

`node agents/tools/watch-activity.mjs --timeout-s 60` reports changed files and task-list updates. It can filter by `--session ID`. Runtime events and heartbeats go to the local temporary directory under `rpg-game-progress`. Set `RPG_GAME_PROGRESS_DIR` to isolate a smoke run.

Claude Code and Codex hooks observe edits and plan work. Start the plan watcher for Claude before editing a planned slice. Codex can start it automatically for one active plan. Copilot CLI starts its own monitor on session start and recovers it after an interruption. Check a particular CLI session with `node agents/tools/copilot-supervision.mjs status SESSION_ID`. A monitor reports activity, while the verdict lives in the plan.
