//! Tasks as an agent meets them: its reports go to the task its
//! conversation works on, or make one, it makes one with a page of its
//! own, ticks the to-dos in that page as in any page, and says when the
//! task is done (`tools/tasks.rs`).

use docsync::tasks::By;
use serde_json::json;

use super::Agent;
use crate::mcp::For;

fn report(name: &str) -> serde_json::Value {
    json!({ "name": name, "title": format!("Reply {name}"), "needs": "Sending asks first" })
}

#[test]
fn a_conversation_without_a_task_makes_one_with_its_first_report() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_project("Email", "").unwrap()));
    let ws = agent.ws();
    let For::Agent(email) = agent.server.tools.who().clone() else {
        unreachable!()
    };
    // Without a task, what it finishes is the conversation: the app keeps
    // that, and nothing changes in the workspace.
    assert!(agent.call("finish", json!({ "result": " " })).is_err());
    let finished = agent.ask("finish", json!({ "result": "Answered" }));
    assert!(crate::tasks::ends_conversation(&finished.to_string()));
    assert!(ws.list_tasks().unwrap().is_empty());

    let first = agent.ask("report", report("anna"));
    let task = first["task"].as_str().unwrap();
    let made = ws.read_task(task).unwrap();
    assert_eq!(made.title, "Reply anna");
    assert_eq!(made.by, Some(By::Agent(email.clone())));
    // In the agent's project, with an empty page.
    assert_eq!(made.project.as_deref(), Some(email.as_str()));
    assert_eq!(ws.read_body(task).unwrap(), "");
    let item = ws.read_item(&email, first["id"].as_str().unwrap()).unwrap();
    assert_eq!(item.task.as_deref(), Some(task));

    // The rest of the conversation works on it.
    let second = agent.ask("report", report("bert"));
    assert_eq!(second["task"], first["task"]);
    assert_eq!(ws.list_tasks().unwrap().len(), 1);

    // It says the task is done, which isn't the conversation's end.
    assert!(agent.call("finish", json!({ "result": " " })).is_err());
    let finished = agent.ask("finish", json!({ "result": "2 replies sent" }));
    assert!(!crate::tasks::ends_conversation(&finished.to_string()));
    let done = ws.read_task(task).unwrap().done.unwrap();
    assert_eq!(done.by, Some(By::Agent(email)));
    assert!(
        agent.history()[0].ends_with("| Finish “Reply anna”"),
        "{:?}",
        agent.history()
    );
}

#[test]
fn a_report_goes_to_the_task_the_conversation_works_on() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_project("Email", "").unwrap()));
    let ws = agent.ws();
    let For::Agent(email) = agent.server.tools.who().clone() else {
        unreachable!()
    };
    let skill = ws.create_skill(&email, "Triage", "").unwrap();
    let on = crate::tasks::start(
        &ws,
        &email,
        &skill,
        "Triage, Mon 8:00",
        &By::Schedule(skill.clone()),
    )
    .unwrap();
    agent.server.work_on(Some(on.clone()));
    let reported = agent.ask("report", report("anna"));
    assert_eq!(reported["task"].as_str(), Some(on.as_str()));
    assert_eq!(ws.list_tasks().unwrap().len(), 1);

    // A later conversation without one, updating that item, carries on in its task.
    agent.server.work_on(None);
    let again = agent.ask("report", report("anna"));
    assert_eq!(again["task"].as_str(), Some(on.as_str()));
    assert_eq!(ws.list_tasks().unwrap().len(), 1);
}

#[test]
fn a_conversation_without_a_task_makes_one_whose_page_starts_with_its_text() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_project("Script coach", "").unwrap()));
    let ws = agent.ws();
    let For::Agent(coach) = agent.server.tools.who().clone() else {
        unreachable!()
    };
    let text = "- [ ] Script\n- [ ] Record\n  - [ ] Set up the light\n\nThe hook comes first.";

    // It needs a title, of one line.
    let failed = |agent: &mut Agent, args: serde_json::Value| agent.call("make_task", args).unwrap_err();
    assert!(failed(&mut agent, json!({ "text": text })).contains("title"));
    assert!(failed(&mut agent, json!({ "title": " " })).contains("needs a title"));
    assert!(failed(&mut agent, json!({ "title": "x".repeat(81) })).contains("at most 80"));
    assert!(ws.list_tasks().unwrap().is_empty());

    let made = agent.ask(
        "make_task",
        json!({ "title": " Ep. 42:\n Git worktrees ", "text": text }),
    );
    assert_eq!(made["did"], "made");
    let id = made["task"].as_str().unwrap().to_string();
    let task = ws.read_task(&id).unwrap();
    assert_eq!(task.title, "Ep. 42: Git worktrees");
    assert_eq!(task.by, Some(By::Agent(coach.clone())));
    assert_eq!(task.project.as_deref(), Some(coach.as_str()));
    assert_eq!(ws.read_body(&id).unwrap(), format!("{text}\n"));
    assert!(
        agent.history()[0].ends_with("| Make task “Ep. 42: Git worktrees”"),
        "{:?}",
        agent.history()
    );

    // The conversation works on it: again changes nothing, and says so.
    let again = agent.ask("make_task", json!({ "title": "Ep. 43", "text": "- [ ] Other" }));
    assert_eq!(
        (&again["task"], &again["did"]),
        (&made["task"], &json!("nothing"))
    );
    assert!(
        again["why"]
            .as_str()
            .unwrap()
            .contains("“Ep. 42: Git worktrees” already")
    );
    assert_eq!(ws.list_tasks().unwrap().len(), 1);
    // What it reports goes there too.
    assert_eq!(agent.ask("report", report("anna"))["task"], made["task"]);

    // It ticks a to-do as it changes any page, adds one, and none of that
    // says the task is done: not the last tick either.
    let edits = json!([
        { "old_text": "- [ ] Script", "new_text": "- [x] Script" },
        { "old_text": "- [ ] Record", "new_text": "- [x] Record" },
        { "old_text": "  - [ ] Set up the light", "new_text": "  - [x] Set up the light\n- [x] Edit" },
    ]);
    agent.ask("update_page", json!({ "id": id, "edits": edits }));
    let counted = docsync::todos::count(&ws.read_body(&id).unwrap());
    assert_eq!((counted.ticked, counted.total), (4, 4));
    assert!(ws.read_task(&id).unwrap().done.is_none());

    // One without text is made the same way, with an empty page.
    agent.server.work_on(None);
    let bare = agent.ask("make_task", json!({ "title": "Ep. 43" }));
    assert_eq!(ws.read_body(bare["task"].as_str().unwrap()).unwrap(), "");
    assert_eq!(ws.list_tasks().unwrap().len(), 2);
}

#[test]
fn only_an_agent_has_the_task_tools_and_the_checklists_tools_are_gone() {
    let names = |who: &For| -> Vec<String> {
        crate::mcp::tools::definitions(who)
            .as_array()
            .unwrap()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_string())
            .collect()
    };
    let own = names(&For::Agent("email".into()));
    for tool in ["make_task", "finish"] {
        assert!(own.iter().any(|name| name == tool), "{tool}");
    }
    for tool in ["plan", "tick"] {
        assert!(!own.iter().any(|name| name == tool), "{tool}");
    }
    let anyone = names(&For::Anyone);
    assert!(!anyone.iter().any(|name| name == "make_task" || name == "finish"));
}
