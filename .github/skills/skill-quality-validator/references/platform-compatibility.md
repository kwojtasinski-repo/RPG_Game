# GitHub Copilot runtime compatibility

This validator intentionally discovers only `.github/skills/` (repository) and `~/.copilot/skills/` (personal). Repository-first is validator policy, not a claim about native runtime precedence. Explicit paths can target other authorized locations. No other automatic discovery roots are supported.

| Runtime | Discovery notes | Tool policy |
|---|---|---|
| Copilot CLI | Repository and personal roots when accessible | allowed-tools can pre-authorize specified tools; not a denylist |
| VS Code | Repository root; personal root only if accessible to active harness | Resolve actual capabilities from available tools; do not assume CLI permission behavior |
| Cloud agent | Repository root; personal scope generally not available unless explicitly exposed | Runtime permissions govern access |
| Unknown | Use accessible roots only | No assumptions about tool aliases or approval behavior |

Capability mapping: file read (read-file or equivalent), discovery (glob/list/search), text search (grep or equivalent), user interaction (chat question or available question tool). Names vary by runtime. Do not call a guessed tool name or use shell as a substitute. If capability absent, follow workflow fallback.

Core metadata: name and description. Optional metadata such as argument-hint and allowed-tools must be checked against intended runtime; argument-hint is a UI hint, not an argument parser. This validator intentionally omits allowed-tools to avoid unverified pre-authorization aliases and declares read-only capabilities in its body. Missing allowed-tools alone is not a violation under this rubric.

Official references (consult separately when maintaining this policy; no network access required for audits):
- https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills
- https://code.visualstudio.com/docs/agent-customization/agent-skills
- https://docs.github.com/en/copilot/concepts/customizations/agent-skills

Policy reviewed 2026-11-27. Runtime behavior has not been tested; report unknown support explicitly.
