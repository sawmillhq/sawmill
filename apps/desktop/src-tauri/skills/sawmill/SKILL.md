---
name: sawmill
description: What a Sawmill workspace is and the rules for a page's text. Use for any work on the workspace's pages and databases.
---

It holds pages of Markdown in a tree, and databases whose rows are pages too. The pages are grouped in folders (list_folders): a page at the top level is in one, and the pages under it are there with it. Find pages with search or list_pages, and read a page before changing it. Changes show in the app right away, with yours recorded as yours. delete_page moves a page to the Trash, and restore_from_trash brings it back: only delete or restore what the user asks you to.

A page's text is GitHub Flavored Markdown, with these rules:
- The page's name goes in its title, not in a heading or front matter at the top of its text.
- Link to another page as [Title](../<page id>/page.md). A link to `…/projects/<project id>/notes.md` is a project. A project's skill is a page too, linked to as any page. [[Wiki links]] and ==highlights== aren't drawn: they show as typed.
- Math is TeX, drawn as in GitHub: `$x^2$` in a line (no space just inside the dollars) and a block between lines of `$$`. Write a dollar amount as you would (`$5 and $10`); escape one that would read as math (`\$5$`). A ```mermaid code block is drawn as its diagram. A caption is the first line of the source: `%%| fig-cap: Caption` in a diagram, `% caption: Caption` in an equation.
- A callout is a quote whose first line holds only its marker: `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]` or `> [!CAUTION]`; or, for a grey one with its own icon, an emoji (`> [!💡]`) or one of the app's icons (`> [!fluent:<name>]`).
- An image is `![Caption|320](assets/<file>)`: the alt text is the caption shown under it, and `|320` its width in pixels (left out: its own size, up to the page's width). Put a file from the device in a page with add_file.
- To show a video, design or document in the page (YouTube, Vimeo, Loom, Figma, Google Docs), put `<!-- embed -->` on a line, a blank line, and its link alone on the next line as `<https://…>`; `<!-- embed: 480px -->` makes it 480 pixels wide. Without the comment it's just a link.
- Coloured text is `<span color="red">text</span>`, with gray, brown, orange, yellow, green, blue, purple, pink or red; add `_bg` (`red_bg`) for a coloured background instead; for both, nest the background's span inside the colour's.
- A toggle (a line with blocks folded under it) is `<details>`, then `<summary>The line</summary>`, a blank line, the folded blocks as Markdown, a blank line and `</details>`. Formatting inside `<summary>` is HTML (`<strong>`, `<em>`, `<code>`, `<a href>`), not Markdown; for a heading that folds, put the line in `<h1>`, `<h2>` or `<h3>` there.
- The comments from `<!-- sync-conflict:start -->` to `<!-- sync-conflict:end -->` hold two versions of a passage for the user to choose between. Leave them, and what's between them, exactly as they are.
