use super::*;
use crate::ai::{About, Answer, Status};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

/// What a provider was asked: the prompt, the conversation, the file
/// for its output and the instructions.
pub(super) type Question = (String, Conversation, Option<PathBuf>, String);

/// A provider that says what it's told to, and remembers what it was asked.
#[derive(Default)]
pub(super) struct Scripted {
    pub(super) events: Vec<Event>,
    pub(super) result: Option<Result<Answer, String>>,
    pub(super) asked: Mutex<Vec<Question>>,
    /// What the person says while it answers, after so many events.
    pub(super) said: Option<(usize, String)>,
    /// The model and effort of each question.
    pub(super) models: Mutex<Vec<Asked>>,
}

impl Provider for Scripted {
    fn about(&self) -> About {
        About {
            id: "scripted",
            name: "Scripted",
            description: "",
            uses: &[Use::Text],
            get_url: "",
        }
    }

    fn status(&self) -> Status {
        Status::Missing
    }

    fn ask(&self, request: &Request, stop: &Stop, on_event: &mut dyn FnMut(Event)) -> Result<Answer, String> {
        self.asked.lock().unwrap().push((
            request.prompt.clone(),
            request.conversation.clone(),
            request.record.clone(),
            request.instructions.to_string(),
        ));
        self.models.lock().unwrap().push(request.model.clone());
        for (i, event) in self.events.iter().enumerate() {
            if let Some((after, said)) = &self.said
                && *after == i
            {
                stop.heard(said);
            }
            on_event(event.clone());
        }
        self.result.clone().unwrap_or(Ok(Answer { text: String::new() }))
    }
}

pub(super) fn workspace() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let git = Arc::new(crate::git::git());
    docsync::SyncEngine::init(
        git,
        dir.path(),
        docsync::SyncConfig::new("laptop"),
        Arc::new(docsync::SystemClock),
    )
    .unwrap();
    dir
}

fn text(text: &str) -> Event {
    Event::Text { text: text.into() }
}

/// Ask in `chat`, new or not, with Sawyer.
fn run_in(
    provider: &Scripted,
    root: &Path,
    chat: &str,
    question: &str,
    page: Option<&str>,
) -> (Turn, Vec<Progress>) {
    let mut progress = Vec::new();
    let turn = ask(
        provider,
        root,
        chat,
        None,
        None,
        None,
        question.to_string(),
        With::Page(page),
        None,
        &Stop::default(),
        &mut |p| progress.push(p),
    )
    .unwrap();
    (turn, progress)
}

/// Ask the first question of a new chat.
fn run(provider: &Scripted, root: &Path, question: &str, page: Option<&str>) -> (Turn, Vec<Progress>) {
    run_in(provider, root, "900", question, page)
}

/// The only chat there is.
fn only_chat(root: &Path) -> Chat {
    let chats = list(root);
    assert_eq!(chats.len(), 1);
    Chat::load(root, &chats[0].id)
}

#[test]
fn a_question_is_answered_kept_and_continued() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    ws.create_page_with("roadmap00001", "Roadmap", None, Default::default(), "Soon.\n")
        .unwrap();
    let provider = Scripted {
        events: vec![
            Event::Conversation { id: "c1".into() },
            text("Let me look."),
            Event::Tool {
                id: "t1".into(),
                name: "read_page".into(),
                input: json!({"id": "roadmap00001"}),
            },
            Event::ToolDone {
                id: "t1".into(),
                failed: false,
                result: "{}".into(),
            },
            text("\n\n"),
            text("It says soon."),
        ],
        result: Some(Ok(Answer {
            text: "It says soon.".into(),
        })),
        ..Scripted::default()
    };

    let (turn, progress) = run_in(
        &provider,
        root,
        "100",
        "What does this page say?",
        Some("roadmap00001"),
    );
    let read = Step {
        did: "Read".into(),
        what: Some("Roadmap".into()),
        page: Some("roadmap00001".into()),
        // After “Let me look.”: what it said on the way.
        after: Some(12),
        ..Step::default()
    };
    // Everything it wrote, in the order it wrote it.
    assert_eq!(turn.answer, "Let me look.\n\nIt says soon.");
    assert_eq!(turn.steps, std::slice::from_ref(&read));
    assert_eq!((turn.problem.as_ref(), turn.stopped), (None, false));
    // When it ended, for how long it took.
    assert!(turn.answered.is_some_and(|answered| answered >= turn.asked));
    assert_eq!(
        progress,
        [
            Progress::Text {
                text: "Let me look.".into()
            },
            Progress::Step { step: read },
            Progress::Text { text: "\n\n".into() },
            Progress::Text {
                text: "It says soon.".into()
            },
        ]
    );

    run_in(&provider, root, "100", "And then?", None);
    let asked = provider.asked.lock().unwrap();
    // The open page goes along; the first question starts the conversation.
    assert_eq!(
        asked[0].0,
        "[The person has the page “Roadmap” open (id roadmap00001). “This page” means that one.]\n\nWhat does this page say?"
    );
    assert_eq!(asked[0].1, Conversation::New);
    // The next one continues it.
    assert_eq!(asked[1].0, "And then?");
    assert_eq!(asked[1].1, Conversation::Continue("c1".into()));
    // Each question's output has a file of its own, on this device.
    let record = asked[0].2.as_ref().unwrap();
    assert!(record.starts_with(root.join(".docsync").join("ai-runs")));

    let kept = only_chat(root);
    assert_eq!(kept.turns.len(), 2);
    assert_eq!(kept.turns[0], turn);
    assert_eq!(kept.provider.as_deref(), Some("scripted"));
    assert_eq!(kept.conversation.as_deref(), Some("c1"));
}

#[test]
fn earlier_chats_are_listed_with_the_last_one_asked_in_first() {
    let dir = workspace();
    let root = dir.path();
    assert!(list(root).is_empty());
    let chat = |turns: &[(&str, u64)]| Chat {
        turns: turns
            .iter()
            .map(|(question, asked)| Turn {
                question: question.to_string(),
                asked: *asked,
                ..Turn::default()
            })
            .collect(),
        ..Chat::default()
    };
    let long = format!("  {}\nand a second line", "word ".repeat(40));
    chat(&[("About the roadmap", 100), ("And then?", 400)])
        .save(root, "100")
        .unwrap();
    chat(&[(&long, 200)]).save(root, "200").unwrap();
    // Not chats: nothing asked, not by an id, not readable.
    chat(&[]).save(root, "300").unwrap();
    fs::write(Chat::dir(root).join("notes.json"), "{}").unwrap();
    fs::write(Chat::dir(root).join("500.json"), "{ not json").unwrap();

    let chats = list(root);
    assert_eq!(
        chats
            .iter()
            .map(|chat| (chat.id.as_str(), chat.asked))
            .collect::<Vec<_>>(),
        [("100", 400), ("200", 200)]
    );
    assert_eq!(chats[0].title, "About the roadmap");
    // One line of the first question, cut at a word.
    assert_eq!(chats[1].title, format!("{}…", "word ".repeat(16).trim_end()));

    // A new chat is one more; asking in an earlier one adds to that.
    let provider = Scripted::default();
    run_in(&provider, root, "150", "Something else", None);
    run_in(&provider, root, "200", "More on this", None);
    let chats = list(root);
    assert_eq!(chats.len(), 3);
    assert_eq!(chats[0].id, "200");
    assert_eq!(
        (chats[1].id.as_str(), chats[1].title.as_str()),
        ("150", "Something else")
    );
    assert_eq!(Chat::load(root, "200").turns.len(), 2);
}

#[test]
fn an_agents_open_items_go_with_the_question_not_its_instructions() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let coach = ws.create_project("Script coach", "").unwrap();
    let provider = Scripted::default();
    let ask_coach = |question: &str| {
        ask(
            &provider,
            root,
            "100",
            Some(&coach),
            None,
            None,
            question.into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };
    ask_coach("Hi");
    let report = docsync::inbox::Report {
        name: "hook".into(),
        title: "Which hook?".into(),
        ..Default::default()
    };
    ws.report(&coach, &report, 100).unwrap();
    ask_coach("And now?");

    let asked = provider.asked.lock().unwrap();
    // The instructions stay the same, so the conversation's cache holds.
    assert_eq!(asked[0].3, asked[1].3);
    assert!(!asked[1].3.contains("Which hook?"), "{}", asked[1].3);
    assert_eq!(asked[0].0, "Hi");
    let prompt = &asked[1].0;
    assert!(prompt.contains("<item name=\"hook\">"), "{prompt}");
    assert!(prompt.contains("Which hook?"), "{prompt}");
    assert!(prompt.ends_with("And now?"), "{prompt}");
}

#[test]
fn an_agent_is_told_once_what_was_skipped_when_its_answer_gets_through() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let coach = ws.create_project("Script coach", "").unwrap();
    let report = docsync::inbox::Report {
        name: "hook".into(),
        title: "Which hook?".into(),
        ..Default::default()
    };
    let item = ws.report(&coach, &report, 100).unwrap().id;
    assert!(inbox::skip(&ws, &coach, &item, 100).unwrap());
    let prompt = |provider: &Scripted, agent: Option<&str>| {
        ask(
            provider,
            root,
            if agent.is_some() { "100" } else { "200" },
            agent,
            None,
            None,
            "Hi".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap();
        provider.asked.lock().unwrap().last().unwrap().0.clone()
    };
    let told = "“Which hook?” (name “hook”)";
    // Not Sawyer, whose item it isn't.
    assert!(!prompt(&Scripted::default(), None).contains(told));
    // A run that failed didn't tell it.
    let failing = Scripted {
        result: Some(Err("No connection".into())),
        ..Scripted::default()
    };
    assert!(prompt(&failing, Some(&coach)).contains(told));
    let works = Scripted::default();
    let asked = prompt(&works, Some(&coach));
    assert!(asked.contains(told) && asked.ends_with("Hi"), "{asked}");
    assert!(!prompt(&works, Some(&coach)).contains("skipped"));
}

#[test]
fn a_chat_started_about_an_item_keeps_it_and_its_agent_is_told_which() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let coach = ws.create_project("Script coach", "").unwrap();
    let report = docsync::inbox::Report {
        name: "hook".into(),
        title: "Which hook?".into(),
        ..Default::default()
    };
    let item = ws.report(&coach, &report, 100).unwrap().id;
    let provider = Scripted::default();
    let ask_coach = |chat: &str, question: &str| {
        ask(
            &provider,
            root,
            chat,
            Some(&coach),
            None,
            None,
            question.into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };
    // Not one that isn't the agent's.
    about_item(root, "100", &coach, "nothing");
    about_item(root, "100", &coach, &item);
    ask_coach("100", "Neither, really");
    // Once it has started, it stays about what it was.
    about_item(root, "100", &coach, "other");
    ask_coach("100", "And now?");

    let listed = list(root);
    assert_eq!(listed[0].item.as_deref(), Some(item.as_str()));
    let asked = provider.asked.lock().unwrap();
    for (prompt, ..) in asked.iter() {
        assert!(prompt.contains("about your Inbox item named “hook”"), "{prompt}");
    }

    // Once the item is settled, there's nothing to say about it.
    ws.close_item(&coach, &item, 200).unwrap();
    drop(asked);
    ask_coach("100", "Thanks");
    let prompt = &provider.asked.lock().unwrap()[2].0;
    assert!(!prompt.contains("Inbox item named"), "{prompt}");
}

#[test]
fn a_chat_with_an_agent_stays_with_it() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let coach = ws.create_project("Script coach", "Helps write scripts.").unwrap();
    let provider = Scripted::default();
    let ask_in = |chat: &str, agent: Option<&str>| {
        ask(
            &provider,
            root,
            chat,
            agent,
            None,
            None,
            "Hi".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
    };
    ask_in("100", Some(&coach)).unwrap();
    // Asked again without an agent, it's still the agent's chat.
    ask_in("100", None).unwrap();
    ask_in("200", None).unwrap();
    let asked = provider.asked.lock().unwrap();
    let instructions = asked.iter().map(|a| a.3.as_str()).collect::<Vec<_>>();
    assert_eq!(instructions[0], projects::instructions(&ws, &coach).unwrap());
    assert_eq!(instructions[1], instructions[0]);
    assert_eq!(instructions[2], *ai::INSTRUCTIONS);
    let listed = list(root);
    let agent_of = |id: &str| listed.iter().find(|c| c.id == id).unwrap().agent.clone();
    assert_eq!(agent_of("100"), Some(coach.clone()));
    assert_eq!(agent_of("200"), None);
    drop(asked);

    // An agent that's gone answers no more, and nothing is asked.
    fs::remove_dir_all(root.join("projects").join(&coach)).unwrap();
    assert_eq!(
        ask_in("100", None).unwrap_err(),
        "This project isn't in the workspace any more."
    );
    assert_eq!(provider.asked.lock().unwrap().len(), 3);
    assert_eq!(Chat::load(root, "100").turns.len(), 2);
}

#[test]
fn a_new_agent_chat_goes_on_with_the_agent_it_made() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    // What create_project would have made.
    let coach = ws.create_project("Script coach", "").unwrap();
    let made = |failed: bool| Scripted {
        events: vec![
            Event::Tool {
                id: "t1".into(),
                name: "create_project".into(),
                input: json!({"name": "Script coach"}),
            },
            Event::ToolDone {
                id: "t1".into(),
                failed,
                result: json!({ "id": coach }).to_string(),
            },
        ],
        ..Scripted::default()
    };
    let ask_in = |provider: &Scripted, chat: &str, agent: Option<&str>| {
        ask(
            provider,
            root,
            chat,
            agent,
            None,
            None,
            "Hi".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };

    // Until it's made, the chat is for making one.
    let refused = made(true);
    ask_in(&refused, "100", Some(NEW_PROJECT));
    assert_eq!(refused.asked.lock().unwrap()[0].3, *projects::MAKING);
    assert_eq!(Chat::load(root, "100").agent.as_deref(), Some(NEW_PROJECT));

    let provider = made(false);
    let turn = ask_in(&provider, "100", None);
    assert_eq!(turn.steps[0].did, "Made the project");
    assert_eq!(Chat::load(root, "100").agent.as_deref(), Some(coach.as_str()));
    ask_in(&provider, "100", None);
    let asked = provider.asked.lock().unwrap();
    assert_eq!(asked[1].3, projects::instructions(&ws, &coach).unwrap());
}

#[test]
fn sawyer_is_told_what_it_has_on_this_device() {
    let dir = workspace();
    let provider = Scripted::default();
    let sawyer = device::Access::default().on_device("/sawyer-work".into());
    // Talking to Sawyer, and making an agent with it.
    for (chat, agent, starts) in [
        ("100", None, ai::INSTRUCTIONS.as_str()),
        ("200", Some(NEW_PROJECT), projects::MAKING.as_str()),
    ] {
        ask(
            &provider,
            dir.path(),
            chat,
            agent,
            None,
            Some(sawyer.clone()),
            "Hi".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap();
        let asked = provider.asked.lock().unwrap();
        let instructions = &asked.last().unwrap().3;
        assert!(instructions.starts_with(starts), "{instructions}");
        assert!(instructions.contains("/sawyer-work"), "{instructions}");
    }
}

#[test]
fn a_chat_goes_by_digits_only() {
    assert!(check_id("1795966109563").is_ok());
    for id in ["", "../settings", "12a", "1/2", "123456789012345678901"] {
        assert!(check_id(id).is_err(), "{id}");
    }
}

#[test]
fn a_conversation_with_another_provider_is_not_continued() {
    let dir = workspace();
    let chat = Chat {
        provider: Some("another".into()),
        conversation: Some("theirs".into()),
        ..Chat::default()
    };
    chat.save(dir.path(), "100").unwrap();
    let provider = Scripted {
        events: vec![Event::Conversation { id: "mine".into() }],
        ..Scripted::default()
    };
    run_in(&provider, dir.path(), "100", "Hello?", None);
    assert_eq!(provider.asked.lock().unwrap()[0].1, Conversation::New);
    let kept = Chat::load(dir.path(), "100");
    assert_eq!(
        (kept.provider.as_deref(), kept.conversation.as_deref()),
        (Some("scripted"), Some("mine"))
    );
}

#[test]
fn a_failure_is_kept_with_what_was_written() {
    let dir = workspace();
    let provider = Scripted {
        events: vec![text("I was about to")],
        result: Some(Err("Usage limit reached".into())),
        ..Scripted::default()
    };
    let (turn, _) = run(&provider, dir.path(), "Go on", None);
    assert_eq!(turn.answer, "I was about to");
    assert_eq!(turn.problem.as_deref(), Some("Usage limit reached"));
    assert_eq!(only_chat(dir.path()).turns, [turn]);
}

#[test]
fn a_stopped_answer_is_kept_as_far_as_it_got() {
    let dir = workspace();
    let provider = Scripted {
        events: vec![text("Half an")],
        result: Some(Err("Stopped.".into())),
        ..Scripted::default()
    };
    let stop = Stop::default();
    stop.stop();
    let turn = ask(
        &provider,
        dir.path(),
        "100",
        None,
        None,
        None,
        "Go on".into(),
        With::Page(None),
        None,
        &stop,
        &mut |_| {},
    )
    .unwrap();
    assert_eq!(turn.answer, "Half an");
    assert!(turn.stopped);
    assert_eq!(turn.problem, None);
}

#[test]
fn an_answer_that_was_not_written_in_pieces_is_shown_whole() {
    let dir = workspace();
    let provider = Scripted {
        result: Some(Ok(Answer {
            text: "All at once.".into(),
        })),
        ..Scripted::default()
    };
    assert_eq!(run(&provider, dir.path(), "Hi", None).0.answer, "All at once.");
}

#[test]
fn only_the_last_runs_are_kept() {
    let dir = tempfile::tempdir().unwrap();
    let runs = dir.path().join(".docsync").join("ai-runs");
    fs::create_dir_all(&runs).unwrap();
    for asked in 1..=25u64 {
        fs::write(runs.join(format!("{asked:013}.jsonl")), "").unwrap();
    }
    fs::write(runs.join("notes.txt"), "").unwrap();
    let next = record_for(dir.path(), 26);
    assert_eq!(next, runs.join("0000000000026.jsonl"));
    let mut left: Vec<String> = fs::read_dir(&runs)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    left.sort();
    // With the one about to be written, twenty.
    assert_eq!(left.len(), 19 + 1);
    assert_eq!(left[0], "0000000000007.jsonl");
    assert_eq!(left[19], "notes.txt");
}

#[test]
fn a_chat_file_that_cannot_be_read_is_a_new_chat() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir_all(Chat::dir(dir.path())).unwrap();
    fs::write(Chat::path(dir.path(), "100"), "{ not json").unwrap();
    assert!(Chat::load(dir.path(), "100").turns.is_empty());
}

#[test]
fn what_the_person_says_meanwhile_is_kept_where_it_was_said() {
    let dir = workspace();
    let heard = Event::Heard {
        text: "Answer in French".into(),
    };
    let provider = Scripted {
        events: vec![text("Reading “é”."), heard, text(" Now in French.")],
        said: Some((1, "Answer in French".into())),
        ..Scripted::default()
    };
    let (turn, progress) = run_in(&provider, dir.path(), "100", "Read it", None);
    assert_eq!(
        turn.said,
        [Said {
            text: "Answer in French".into(),
            after: "Reading “é”.".encode_utf16().count(),
            heard: true,
        }]
    );
    assert!(progress.contains(&Progress::Heard {
        text: "Answer in French".into()
    }));
    assert_eq!(Chat::load(dir.path(), "100").turns[0].said, turn.said);
}

#[test]
fn a_made_agent_gets_the_folders_it_was_made_from() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let coach = ws.create_project("Email", "").unwrap();
    let outside = tempfile::tempdir().unwrap();
    let folder = |name: &str| {
        let path = fs::canonicalize(outside.path()).unwrap().join(name);
        fs::create_dir_all(&path).unwrap();
        path
    };
    let (email, photos, given) = (folder("email"), folder("photos"), folder("given"));
    fs::write(email.join("rules.md"), "").unwrap();
    fs::write(given.join("notes.md"), "").unwrap();
    let call = |id: &str, name: &str, input: Value, result: Value| {
        [
            Event::Tool {
                id: id.into(),
                name: name.into(),
                input,
            },
            Event::ToolDone {
                id: id.into(),
                failed: false,
                result: result.to_string(),
            },
        ]
    };
    let provider = Scripted {
        events: [
            call(
                "t1",
                "Read",
                json!({ "file_path": email.join("rules.md") }),
                json!({}),
            ),
            call(
                "t2",
                "Read",
                json!({ "file_path": given.join("notes.md") }),
                json!({}),
            ),
            call(
                "t3",
                "create_project",
                json!({ "name": "Email" }),
                json!({ "id": coach }),
            ),
        ]
        .concat(),
        ..Scripted::default()
    };
    let sawyer = device::Access::default()
        .with_folder(email.clone())
        .with_folder(photos)
        .on_device("/sawyer-work".into());
    let stop = Stop::default();
    // Given for good while it made the agent.
    stop.answer("asked", Reply::Folder(given.clone()));
    ask(
        &provider,
        root,
        "100",
        Some(NEW_PROJECT),
        None,
        Some(sawyer),
        "Make an email agent".into(),
        With::Page(None),
        None,
        &stop,
        &mut |_| {},
    )
    .unwrap();
    let folders: Vec<PathBuf> = projects::device::read(&ws, &coach)
        .folders
        .into_iter()
        .map(|folder| folder.path)
        .collect();
    assert_eq!(folders, [email, given]);
}

#[test]
fn a_chat_keeps_the_model_it_was_asked_with() {
    let dir = workspace();
    let root = dir.path();
    let provider = Scripted::default();
    let ask_with = |model: &str, effort: &str| {
        ask(
            &provider,
            root,
            "900",
            None,
            None,
            None,
            "Hi".into(),
            With::Page(None),
            Some(models::Choice {
                model: model.into(),
                effort: effort.into(),
                fast: false,
            }),
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };
    ask_with("opus", "high");
    assert_eq!(Chat::load(root, "900").model.as_deref(), Some("opus"));
    assert_eq!(list(root)[0].effort.as_deref(), Some("high"));
    // Another for the next question.
    ask_with("sonnet", "low");
    assert_eq!(Chat::load(root, "900").model.as_deref(), Some("sonnet"));
    let asked = provider.models.lock().unwrap();
    assert_eq!(asked[0].effort.as_deref(), Some("high"));
    assert_eq!(asked[1].model.as_deref(), Some("sonnet"));
}

#[test]
fn a_chat_keeps_the_task_it_works_on_and_its_agent_is_told_of_it() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let email = ws.create_project("Email", "").unwrap();
    let skill = ws.create_skill(&email, "Triage the inbox", "").unwrap();
    let on = tasks::start(
        &ws,
        &email,
        &skill,
        "Triage, Mon 8:00",
        &docsync::tasks::By::Schedule(skill.clone()),
    )
    .unwrap();
    let provider = Scripted::default();
    let ask_in = |chat: &str, task: Option<String>| {
        ask(
            &provider,
            root,
            chat,
            Some(&email),
            task,
            None,
            "Do it".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };
    ask_in("100", Some(on.clone()));
    let prompt = provider.asked.lock().unwrap()[0].0.clone();
    assert!(
        prompt.contains("works on the task “Triage, Mon 8:00”"),
        "{prompt}"
    );
    let listed = &list(root)[0];
    assert_eq!(listed.task.as_deref(), Some(on.as_str()));
    assert!(!listed.failed);

    // A started chat keeps its own.
    ask_in("100", None);
    assert_eq!(list(root)[0].task.as_deref(), Some(on.as_str()));

    // A new one on a task that was done opens it again.
    crate::tasks::finish(&ws, &on, None).unwrap();
    ask_in("200", Some(on.clone()));
    assert!(ws.read_task(&on).unwrap().done.is_none());

    // One kept while tasks had steps named its step too: its task is read.
    let path = Chat::path(root, "100");
    let mut kept: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    kept["task"] = json!({ "task": on, "step": "s" });
    std::fs::write(&path, kept.to_string()).unwrap();
    let old = list(root).into_iter().find(|c| c.id == "100").unwrap();
    assert_eq!(old.task.as_deref(), Some(on.as_str()));
}

#[test]
fn a_chat_without_a_task_takes_the_one_its_first_report_made() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let email = ws.create_project("Email", "").unwrap();
    let made = ws
        .create_task("Reply to Anna", None, Some(&email), "", 1)
        .unwrap();
    let called = |tool: &str, task: &str| Scripted {
        events: vec![
            Event::Tool {
                id: "1".into(),
                name: tool.into(),
                input: json!({ "name": "anna" }),
            },
            Event::ToolDone {
                id: "1".into(),
                failed: false,
                result: json!({ "id": "x", "did": "made", "task": task }).to_string(),
            },
        ],
        ..Scripted::default()
    };
    let go = |provider: &Scripted, chat: &str| {
        ask(
            provider,
            root,
            chat,
            Some(&email),
            None,
            None,
            "Go".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };
    let reported = |task: &str| called("report", task);
    go(&reported(&made.id), "100");
    let listed = list(root).into_iter().find(|c| c.id == "100").unwrap();
    assert_eq!(listed.task.as_deref(), Some(made.id.as_str()));
    // It keeps what it reported, once each: answers to it carry on here.
    go(&reported(&made.id), "100");
    let listed = list(root).into_iter().find(|c| c.id == "100").unwrap();
    assert_eq!(listed.reported, ["x"]);
    assert!(is_with(root, "100", &email) && !is_with(root, "100", "other"));
    assert!(is_with(root, "999", "other"));

    // A task it made of the conversation does the same.
    go(&called("make_task", &made.id), "150");
    let listed = list(root).into_iter().find(|c| c.id == "150").unwrap();
    assert_eq!(listed.task.as_deref(), Some(made.id.as_str()));
    assert!(listed.reported.is_empty());

    // Only a task the workspace has.
    go(&reported("../elsewhere"), "200");
    let listed = list(root).into_iter().find(|c| c.id == "200").unwrap();
    assert_eq!(listed.task, None);
}

#[test]
fn a_chat_with_an_agent_joins_a_task_or_makes_one() {
    let dir = workspace();
    let root = dir.path();
    let ws = Workspace::new(root);
    let email = ws.create_project("Email", "").unwrap();
    let provider = Scripted::default();
    let go = |agent: Option<&str>, chat: &str| {
        ask(
            &provider,
            root,
            chat,
            agent,
            None,
            None,
            "Reply to Anna about March".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap()
    };
    // Not before it started, nor with Sawyer.
    assert!(join::join(&ws, "100", None, None).is_err());
    go(None, "200");
    assert!(join::join(&ws, "200", None, None).is_err());

    go(Some(&email), "100");
    let on = ws.create_task("Sponsors", None, Some(&email), "", 1).unwrap().id;
    crate::tasks::finish(&ws, &on, None).unwrap();
    assert!(join::join(&ws, "100", Some("gone".into()), None).is_err());
    assert_eq!(join::join(&ws, "100", Some(on.clone()), None).unwrap(), on);
    let listed = list(root).into_iter().find(|c| c.id == "100").unwrap();
    assert_eq!(listed.task.as_deref(), Some(on.as_str()));
    // The task it joins is open again.
    assert!(ws.read_task(&on).unwrap().done.is_none());

    // A new one, named after it, in its project, with an empty page.
    go(Some(&email), "300");
    let made = join::join(&ws, "300", None, None).unwrap();
    let task = ws.read_task(&made).unwrap();
    assert_eq!(task.title, "Reply to Anna about March");
    assert_eq!(task.project.as_deref(), Some(email.as_str()));
    assert_eq!(ws.read_body(&made).unwrap(), "");
}
