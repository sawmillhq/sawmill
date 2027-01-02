# Built-in skills

How every agent works in Sawmill, in the Agent Skills format: one folder
per skill, with a `SKILL.md` that starts with its `name` and a
`description` of when to use it. They are built into the app
(`src/ai/skills.rs`), always on and never shown to people
([agents-design.md](../../../../docs/agents-design.md#built-in-skills)).

Write them to the agent, in plain words. A paragraph is one line: the
text goes to the AI as it is.

`working`, `skills`, `inbox` and `tasks` are in every agent's prompt, `making-projects`
in a new agent's chat, and `sawmill` is the MCP server's instructions.
Those listed in `ON_DEMAND` are named in the prompt with their
`description` and read with `read_skill` as `sawmill/<name>`, so a
description says when to read it.
