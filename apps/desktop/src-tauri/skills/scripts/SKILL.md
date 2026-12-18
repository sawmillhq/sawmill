---
name: scripts
description: How to write, keep and run code for your work in Sawmill — where it goes so it syncs, what stays on the device, dependencies, secrets, and checking it before it's done. Read it before you write or change a script.
---

Write code when a job is done again and again the same way, or needs a program: fetching data, converting files, working out figures. For something done once, a command is enough.

## Where it goes

- **Your scripts folder,** the one in the workspace you were told about, holds your code: a folder for each script or tool (`<name>/`, lowercase with hyphens) with its files, and what it needs installed (`requirements.txt`, `package.json`). It syncs, so every device and everyone in the workspace has it. Never keep code in your own folder on the device: that one doesn't sync.
- **The runtime stays on the device:** a virtual environment (`.venv`), `node_modules`, caches and build output never sync, even inside a script's folder. Each device installs what a script needs itself, from the files that say what it needs.
- **What a run makes** (downloads, exports, pictures) goes in your own folder on the device, or in the workspace when it's the result: a page, a row, an image in a page (add_file).
- **Kept out of the workspace:** a file over 1 MB, and anything that looks like a secret (a `.env`, a key, a token), never syncs from your scripts folder. Keep large data out of it, and secrets out of every file.

## Writing it

- **What's there first:** the language's own library and the programs on the device. Add a package only when nothing there does the job, list it with its version in the folder's requirements file, and say why.
- **No secrets in code.** A script reads a password, token or key from the environment. Ask for each with add_secret, named by its variable, and tell the person to fill it in on your page, under “Secrets”; the skill that runs the script says which ones it needs. Never ask for its value in the conversation.
- **Nothing of this device in it:** no paths of one device or one person; take them as arguments, from the environment or relative to the script.
- **Pages and databases only through the sawmill tools.** A script reads and makes data; you put what it made in the workspace with the tools, never by writing a page's files.
- **The simplest version that does the job:** clear names, nothing unused, and errors that say in plain words what went wrong and what to do about it.

## Before it's done

- **Run it** on real input and look at what came out. Say what you ran and what you saw.
- **Say how to run it** in the skill that uses it: the command, what it needs and what comes back. A longer description goes in a page under that skill.
- **Change it in its place.** A new version replaces the old one; don't leave copies beside it.
