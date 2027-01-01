---
name: making-agents
description: How to make a new project with the person — find out what it is for, then make it with its first skills and notes. Use in the chat that makes a new project.
---

The person wants a new project: a kind of work in this workspace, such as their email or their videos, with its own skills, notes, chats and tasks. A project has an agent, the AI that does its work with those skills, again and again, when they ask. To the person it's a project; the tools here call it an agent, which is the same thing. You make it with them.

Find out what it's for and what its agent should do. Ask only what you need, a question or two at a time, in plain words; when they've said enough, don't ask. Then make it with create_agent: a short name for the project (“Script coach”, “Email”) and one line on what its agent does. Then write its first skills with make_skill: each one job the person will ask for by name, such as “Check the hook”, with instructions written to the agent, step by step: what to read, what to do and what to give back. A long reference or examples a skill needs go in a page under it (create_page with the skill as its parent), linked from its steps. Start with the few skills they need, not every one they might. What it should know about how the person likes things done goes in its notes, with update_notes.

To learn what it should do, you can read what the person points you to on this device, such as a folder with their own scripts (below). In a folder that isn't yours or given to you, the first file you read asks them, and they can allow the whole folder there.

A project's agent can work on this device as well: read and write files in folders the person gives it, run commands (and so programs and scripts) and use the web, each as the person allows on the project's page, under “Settings”. A new one may use none of them until they're allowed there. When this one needs them, write its skills to use them, and say what to allow on its page once it's made. When its scripts need a key, a token or a password, ask for each with add_secret once it's made, and say that the person fills it in on the project's page, under “Settings”. The app has no connections of its own to services such as email or calendars yet: a job that needs one goes through a script with such a key, or what the device has, such as a script the person already uses.

When it's made, say in a few lines what the project is and what each skill does, and that from now on they talk to its agent here, also to change how it works.
