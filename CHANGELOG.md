# What's new in Sawmill

<!--
One section per release, newest first, written for the people who use the
app: what they can do now, not how it was built. The app shows this file
under "What's New…", and the Release workflow puts a version's section in
its GitHub release. How to write it: .agents/skills/release/SKILL.md.
-->

## 0.13.0 — 1 January 2027

- **Diagrams and math in pages.** A Mermaid code block shows as its diagram, and `$…$` and `$$…$$` as math. Switch between the drawing and its code, add a caption, or download it as a PNG. The slash menu has "Diagram", "Equation" and "Inline equation".
- **People.** Everyone who edits a workspace has a profile there, with a picture, name and colour you set under Settings › Account. Settings › Workspace lists the people and the agents. On a second device, choose yourself under "On another device?" there, so you're one person everywhere.
- **Ongoing.** It replaces Activity in Work, with one row per task or loose chat, and what waits for you first. "Show all" lists every one, with a search in their titles.
- **A task opens on its current step,** with that step's conversation in the main pane. The dots at the top take you to its other steps.
- **Answer any Inbox item in your own words.** Every item that asks something now has "Other", with a text box. To chat about an item, open it and use its message box; the Chat button on cards and its C shortcut are gone.
- **Claude Opus 5.6 and Sonnet 5.6.** Opus 5.6 is now suggested for chats and Sonnet 5.6 for writing. If you changed a model before, your choices stay; pick the new ones in Settings › AI.
- In an agent's own table, a select column's menu sets which choices mean a row is finished.
- Commands an agent runs one after another show as one line in the chat, which opens to show each.
- A change to an agent now reaches the chats you already have with it.
- Fixes for a page's menu cut off in Library, and for long lists at the top of a task's conversation.
- Plus smaller improvements to style, wording, performance and security, and fixes.

## 0.12.0 — 21 December 2026

- **Tasks with several steps.** An agent plans a task's steps, and you can add, rename, reorder, skip or reassign them in the task's view. "Start" hands an agent its step, and a conversation on the task shows the line of steps at the top.
- **Secrets for an agent.** An agent can ask for the key or token its scripts need, or you add one under "Secrets" on its page. The value stays in this device's keychain, never syncs, and is shown only while you paste it.
- **Chat inside an Inbox item.** "Chat" (or C) opens the item alone, with a message box under its report; the item keeps its chat, and "Back to the chat" returns to it.
- **Answer in your own words.** An agent can offer "Other" on a decision, and a choice you made stays put when the agent updates the item.
- **Add a chat to a task.** A button in the title bar puts a chat on an open task's step, or makes a new task from it. Answers to Inbox items continue in the chat that reported them.
- **Favorite skills in Work.** A favorite skill shows at the top of Work's list, with "Run" on hover.
- **Keep finished work** on an agent's page sets how long its finished runs, closed items and done tasks are kept (90 days unless you change it).
- A database row can hold pages: its page lists them under "Pages inside", and agents can make pages there too.
- The top of a chat shows the icon of the agent you're talking to, and a tab's close button shows only on hover.
- Done tasks stay in Activity, and each conversation on a task lists the task's other conversations.
- A chat's name no longer loses a closing quote that was part of it.
- Plus smaller improvements to style, wording, keyboard shortcuts and security, and fixes.

## 0.11.0 — 16 December 2026

- **Tasks.** Running a skill, a schedule or an agent's report to the Inbox makes a task, which keeps its conversations and Inbox items together and says whether it's done. Activity lists tasks, with a "Stuck" group; "Mark as done" finishes one and moves it to "Done tasks".
- **A task's own view.** A task opens in Work with its steps and their conversations, so you see where it stands at a glance. A task of one step opens as its conversation, with the task at the top.
- **One window per workspace.** The switch at the top of the sidebar lists every workspace on this device with its Inbox count; pick one, or open it in a new window. The windows open when you quit come back after a restart, each where it was.
- **Folders.** Library keeps a workspace's pages in folders. Make, rename, reorder and delete them from the sidebar, give them an icon, and drag pages between them or use "Move to folder…". A deleted folder goes to the Trash with its pages.
- **The Inbox by task.** Items of one task stand together under its title, with how far it is and "Send" for its answers alone; the Inbox's header switches back to one list. An empty Inbox shows what's at work, what's ready for its next step and what was done today.
- Work and Library are now two tabs at the top of the sidebar, and the other list slides into view.
- Once this version opens a workspace, older versions refuse to open or sync it until they're updated.
- A workspace synced through a cloud folder no longer gains a file with every sync.
- Fixes for a page deleted on one device and edited on another coming back without its text.
- Plus smaller improvements to style, motion, wording and performance, and fixes.

## 0.10.0 — 12 December 2026

- **Tabs.** Open several pages, skills, agents and chats at once, each in a tab with its own back and forward. ⌘T opens a new tab with search, "New page" and "New chat"; ⌘-click a row or choose "Open in new tab" to open it in one, and ⌘W closes a tab.
- **Choose Claude's model.** Settings › AI sets the model and reasoning for chats and agents, for writing and for small tasks. A chip beside the question switches a chat's model, and Opus 5.5 and Fable 5.2 can run in fast mode.
- **Run a skill by hand.** "Run" at the top of a skill's page, or the play button on its row in Work, starts a chat with its agent doing the skill.
- **A menu for everything.** "…" on every page, skill, agent and workspace, in the title bar, on its row and on a right-click: rename, duplicate, favorites, move and the Trash.
- **Deleted chats go to the Trash**, where you can restore them, so deleting a chat no longer asks first. The Trash shows in Work too.
- **The Inbox one item at a time.** A switch beside "Oldest first" shows one item at a time; step with ‹ ›, the arrow keys, or J and K.
- **"+" asks what to add:** an empty page, an empty database, or one of the space's databases. Drag a database's view tabs to reorder them, and right-click one for its menu.
- A schedule can carry a prompt, sent each time it starts its skill, and each of its times has a field of its own.
- Embeds get tools to copy, open or change their link, or turn back into a link.
- Open a workspace's folder in your terminal or in Finder, from its "…" menu or from Settings.
- **Developer mode** in Settings › About shows the developer panel, and an agent's files beside its page.
- In the sidebar, a row's chevron shows only under the pointer, and every line lines up.
- Fixes for going back between chats, chats opened from another space, and Esc on a page beside a chat.
- Plus smaller improvements to style, wording, keyboard shortcuts, performance and security, and fixes.

## 0.9.0 — 11 December 2026

- **Schedules.** A skill can start by itself on set days and times, on one device you choose. Set it under the skill's title; "Scheduled" in Work lists every schedule, the next to run first.
- **More column types.** Databases get tags (multi-select), relations to rows of another database, and created and edited time. Tags can be searched, reordered, renamed and coloured, and page colours are brighter.
- **See what's new before updating.** A new version downloads in the background, with its progress on the sidebar's icon. Its notes show first, and it installs only when you choose "Update and restart".
- **The Inbox holds only what needs you.** Cards show all their text, with "Show more" for long text. Activity marks a chat that finished and hasn't been looked at with a green tick.
- New chats get a short name of a few words, and "Who you're talking to" lists the agents of every open space.
- A "New chat" button at the top of Work, also on ⌘⇧O.
- Favorites names a skill's agent, and a skill's page shows what its agent does under its title.
- Updates no longer fail with "403 Forbidden".
- Plus smaller improvements to style, wording and keyboard shortcuts, and fixes.

## 0.8.0 — 11 December 2026

- **Work and Library.** A switch at the top of the sidebar moves between Work (the Inbox, conversations and agents) and Library (your pages). Each keeps its own place, and a page opened from Work opens beside what you're working on.
- **A skill is a page.** An agent's skills open as pages, with everything a page has: images, `[[` links, "Linked from", search and the Trash. Pages under a skill hold what its steps point to. In Work, drag skills to reorder them, put them under another skill or give them to another agent; "…" in a page's title bar moves a page between Library and an agent. A skill no longer has a description.
- **Steer an answer.** While Sawyer or an agent is answering, keep typing: it reads what you send at its next step.
- **Fewer permission questions.** Allowing one file lets it read that folder for the rest of the conversation, and "Allow all of …" gives it the whole project from then on.
- **Built-in skills.** Every agent knows how to work in Sawmill: it says what it needs before it asks, and keeps its scripts in the space, where they sync.
- Messages in a conversation show when they were sent and have a copy button; what an answer did on the way folds under "Worked for …" once it's done.
- Swipe with two fingers to go back and forward. Inbox items are listed oldest first, with a button for newest first.
- Dragging pages in the sidebar works as in Notion.
- Spaces move to a new format when this version opens them: update Sawmill on your other devices to keep them syncing.
- The app is now called Sawmill Beta.
- Plus smaller improvements to style and wording, and fixes.

## 0.7.1 — 10 December 2026

- Making a new agent can read the folders you let Sawyer use, and knows that agents can run commands, use the web and work with files, as you allow on their page.
- Plus smaller improvements to wording, and fixes.

## 0.7.0 — 10 December 2026

- **The sidebar leads with your work.** The Inbox comes first, with its count on the app's icon. "New chat" starts with the agent you talked to last, and Activity lists every conversation, with those waiting for you first. Agents now sit below the spaces.
- **A conversation can fill the window.** "Fill the window" (⌘⇧↩) gives a conversation the whole window, with the page it changed beside it. "Ask" in the bar over a page, or ⌘L, opens a conversation beside the page, in place of the round chat button.
- **Embeds.** Paste a YouTube, Vimeo, Loom, Figma or Google Docs link to show the video, design or document in the page, or pick "Video" in the slash menu. Resize embeds as you resize images.
- **Sawyer and agents can use your device.** On an agent's page, or for Sawyer in Settings › AI, choose whether they may run commands, use the web and change files in folders you pick: Block, Ask first or Allow. When one asks, answer with Allow or Don't allow in the conversation.
- A database's row opens beside the database, in its own pane.
- Typing right after a pasted link no longer adds to the link.
- Plus smaller improvements to security, and fixes.

## 0.6.1 — 3 December 2026

- **Join a space in a GitHub organization.** When you join a space from GitHub, choose your account or one of your organizations, and see that one's spaces.
- Signing in with GitHub no longer asks you to install Sawmill on your own account when your organization already has it.
- Joining finds spaces in organizations with many repositories.
- When a space can't sync because Sawmill can't reach its repository, the message says why and takes you to the page on GitHub that fixes it.
- Deleting a space from this device never offers to delete an organization's repository.
- Plus smaller improvements to wording, and fixes.

## 0.6.0 — 3 December 2026

- **Links between pages.** Type `[[` and a title to link to a page, agent or skill, or pick "Page" in the slash menu to make a subpage and link to it. Links keep working when what they point to is renamed, and resting on one shows a preview.
- **Backlinks.** Every page, agent and skill ends with "Linked from …": what links to it, with the sentence around each link.
- **Trash.** Deleted pages, databases, rows, skills and agents go to the Trash at the bottom of the sidebar, where you can restore them or delete them forever. Agents can use the Trash too.
- **Back and forward.** Go back and forward through what you opened with the arrows in the title bar, ⌘[ and ⌘], or your mouse's side buttons.
- **Spaces in a GitHub organization.** Create a new space, or move one to GitHub, in an organization as well as on your own account.
- Choose the repository's name when a space goes on GitHub, and setting up where a space is kept is now one simple form.
- A refined logo and app icon.
- In lists and code blocks, Tab and Shift+Tab indent and outdent, as in Notion.
- Plus smaller improvements to style, wording, keyboard shortcuts and security, and fixes.

## 0.5.0 — 2 December 2026

- **Agents.** Talk to Sawyer, the built-in assistant, or to one of your space's agents in the AI chat. Make a new agent by telling it what it should do, and ask it to change itself as you work. Several chats can answer at once.
- **Agents in the sidebar.** Every agent has its own page with its name, icon, skills and notes, and its skills are listed under it in the sidebar, where you can open, edit and add them.
- **Inbox.** Agents report what needs you or what to read, and you answer their questions right from the list.
- **Favorites.** Star a page to keep it at the top of the sidebar.
- **Page and workspace icons.** Pick a colourful icon or emoji, or upload an image. Callouts can have any emoji or icon too.
- **Coloured text and backgrounds**, from the selection toolbar or the block menu.
- **Emoji.** Type `:` and a name, or an emoticon, in pages and the AI chat.
- **Side peek.** Open a database row beside its table or board; ⌘-click opens it as the full page.
- **Search across every space** at once.
- An **Image** command in the slash menu, and image files a page no longer uses are cleaned up.
- Only database rows have properties now; regular pages keep just their text.
- Agents working through Sawmill's MCP server can now set icons, move pages, add properties and use the Inbox.
- Questions and notices appear in Sawmill's own dialogs, and menus, panels and dragging move more smoothly.
- Plus smaller improvements to style, motion, wording, keyboard shortcuts and security, and fixes.

## 0.4.0 — 30 November 2026

- **All your workspaces at once.** Every workspace is open and syncing, listed one below the other in the sidebar. Drag them into the order you like.
- **What's New…** in the app menu shows what changed in each version, and a sparkle in the sidebar points it out after an update.
- **Resize the AI chat** beside the page by dragging its left edge.
- The AI chat and the developer panel slide open and closed, as the sidebar does.
- Sawmill asks before opening a workspace folder that came from somewhere else.
- A more consistent look: one style for keyboard focus, headings and shadows, in light and dark mode.
- Fixes for the Delete button's text in dark mode and the oversized "Sign in with GitHub" title.

## 0.3.0 — 29 November 2026

- **AI chat.** Ask about your pages and have the AI work on them. It can open a page it made or changed for you.
- **Connect Claude** in Settings › AI, using your own Claude Code.
- **Writing commands.** Select text to improve it, fix spelling and grammar, shorten it or make it longer.
- **AI agents in your workspace.** Claude Code, Codex and other agents can read and edit your pages through Sawmill's MCP server.
- **Image options:** add a caption, resize, crop, expand and download.
- The app opens the page you were on last, and starts faster.
- A new app icon.
- Fixes for dragging images, and for callouts from Obsidian.
