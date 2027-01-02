//! The to-do items in a page's text (`- [ ] `, `- [x] `: docs/markdown.md),
//! counted. A task's checklist is the to-do items in its page, and how far
//! it is is how many of them are ticked (docs/tasks-design.md, "The
//! page"): worked out from the text whenever it's asked, and never stored.

use crate::import::Fences;
use crate::links::escape;

/// How many to-do items a text has, and how many of them are ticked.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Todos {
    pub ticked: usize,
    pub total: usize,
}

/// The to-do items in `text`: every one, also those nested in another
/// item, a quote, a callout or a toggle. Not what a code block shows.
pub fn count(text: &str) -> Todos {
    let mut todos = Todos::default();
    let mut fences = Fences::default();
    for line in text.lines() {
        // Nested in an item it's indented, and in a quote it follows ">".
        let line = line.trim_start_matches([' ', '\t', '>']);
        if fences.code(line) {
            continue;
        }
        if let Some(ticked) = ticked(line) {
            todos.total += 1;
            todos.ticked += usize::from(ticked);
        }
    }
    todos
}

/// The line of a to-do item that reads `title`, as a page's text has it.
/// One without a title is an empty item, as the editor writes it.
pub(crate) fn line(title: &str, ticked: bool) -> String {
    let mark = if ticked { 'x' } else { ' ' };
    match title.trim() {
        "" => format!("- [{mark}] <br />\n"),
        title => format!("- [{mark}] {}\n", escape(title)),
    }
}

/// Whether the to-do item that starts at `line` is ticked; `None` when
/// the line starts none. A list marker, a box, then what is to do: a box
/// with nothing after it reads as text.
fn ticked(line: &str) -> Option<bool> {
    let numbered = || {
        let digits = line.bytes().take_while(u8::is_ascii_digit).count();
        (digits > 0).then(|| line[digits..].strip_prefix(['.', ')']))?
    };
    let item = line.strip_prefix(['-', '*', '+']).or_else(numbered)?;
    let item = item.strip_prefix(' ')?.trim_start_matches(' ');
    let ticked = match item.get(..3)? {
        "[ ]" => false,
        "[x]" | "[X]" => true,
        _ => return None,
    };
    let what = &item[3..];
    (what.starts_with([' ', '\t']) && !what.trim().is_empty()).then_some(ticked)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn counted(text: &str) -> (usize, usize) {
        let todos = count(text);
        (todos.ticked, todos.total)
    }

    #[test]
    fn to_dos_are_counted_wherever_they_are_nested() {
        let text = "\
# Ep. 42

- [x] Script
- [X] Record
- [ ] Rough cut
  - [x] Cut the pauses
  - [ ] Colour
1. [ ] Thumbnail
2) [x] Upload
* [ ] Schedule

> [!NOTE]
> - [x] In a callout
> > - [ ] In a quote in it

<details>
<summary>Later</summary>

- [ ] In a toggle

</details>
";
        assert_eq!(counted(text), (5, 11));
    }

    #[test]
    fn a_to_do_line_is_written_as_it_is_counted() {
        assert_eq!(line("Script", true), "- [x] Script\n");
        assert_eq!(
            line(" Render `final_cut.mp4` [twice] ", false),
            "- [ ] Render \\`final\\_cut.mp4\\` \\[twice\\]\n"
        );
        assert_eq!(line("", false), "- [ ] <br />\n");
        let text = [line("Script", true), line("", false), line("*", true)].concat();
        assert_eq!(counted(&text), (2, 3));
    }

    #[test]
    fn what_only_looks_like_a_to_do_is_not_counted() {
        let text = "\
- A bullet
- [ ]
- [x]
- [y] Not a box
-[ ] No list item
[ ] No list marker
Text with - [ ] in it
- [link](page.md)

```markdown
- [ ] In a code block
```

- In an item:

  ~~~
  - [x] in its code block
  ~~~
";
        assert_eq!(counted(text), (0, 0));
        assert_eq!(counted(""), (0, 0));
    }
}
