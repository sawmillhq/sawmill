//! Tasks as an agent meets them: its reports go to the task its
//! conversation works on, or make one, it plans and ticks the task's
//! checklist, and says when the task is done (`tools/tasks.rs`).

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
    assert!(agent.call("tick", json!({ "items": ["x"] })).is_err());

    let first = agent.ask("report", report("anna"));
    let task = first["task"].as_str().unwrap();
    let made = ws.read_task(task).unwrap();
    assert_eq!(made.title, "Reply anna");
    assert_eq!(made.by, Some(By::Agent(email.clone())));
    // In the agent's project, with nothing to tick.
    assert_eq!(made.project.as_deref(), Some(email.as_str()));
    assert!(made.checklist.is_empty());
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
fn a_plan_makes_a_task_with_a_checklist_in_a_conversation_without_one() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_project("Script coach", "").unwrap()));
    let ws = agent.ws();
    let For::Agent(coach) = agent.server.tools.who().clone() else {
        unreachable!()
    };
    let items = json!([{ "title": "Record" }, { "title": " Script\n check " }, { "title": "Edit" }]);

    // It needs a title, and items that are new.
    let failed = |agent: &mut Agent, args: serde_json::Value| agent.call("plan", args).unwrap_err();
    assert!(failed(&mut agent, json!({ "items": items })).contains("“title”"));
    assert!(failed(&mut agent, json!({ "title": "Ep. 42" })).contains("“items”"));
    let known = json!({ "title": "Ep. 42", "items": [{ "id": "x", "title": "Record" }] });
    assert!(failed(&mut agent, known).contains("leave “id” out"));
    assert!(ws.list_tasks().unwrap().is_empty());

    let made = agent.ask("plan", json!({ "title": "Ep. 42", "items": items }));
    let task = ws.read_task(made["task"].as_str().unwrap()).unwrap();
    assert_eq!(task.title, "Ep. 42");
    assert_eq!(task.by, Some(By::Agent(coach.clone())));
    assert_eq!(task.project.as_deref(), Some(coach.as_str()));
    let titles: Vec<&str> = task.checklist.iter().map(|item| item.title.as_str()).collect();
    assert_eq!(titles, ["Record", "Script check", "Edit"]);
    assert_eq!(
        made["items"][2],
        json!({ "id": task.checklist[2].id, "title": "Edit" })
    );
    assert!(
        agent.history()[0].ends_with("| Plan “Ep. 42”"),
        "{:?}",
        agent.history()
    );

    // The conversation works on it: it ticks what's completed, in any
    // order, takes a tick back, and none of that says the task is done.
    let id = |n: usize| task.checklist[n].id.clone();
    assert!(agent.call("tick", json!({ "items": [] })).is_err());
    assert!(
        agent
            .call("tick", json!({ "items": ["nothing"] }))
            .unwrap_err()
            .contains("no item")
    );
    agent.ask("tick", json!({ "items": [id(2), id(1), id(0)] }));
    agent.ask("tick", json!({ "items": [id(0)], "done": false }));
    let read = ws.read_task(&task.id).unwrap();
    let ticked: Vec<bool> = read.checklist.iter().map(|item| item.done.is_some()).collect();
    assert_eq!(ticked, [false, true, true]);
    assert_eq!(
        read.checklist[1].done.as_ref().unwrap().by,
        Some(By::Agent(coach))
    );
    assert!(read.done.is_none());
    agent.ask("tick", json!({ "items": [id(0)] }));
    assert!(ws.read_task(&task.id).unwrap().done.is_none());

    // A task without a checklist is made the same way.
    agent.server.work_on(None);
    let bare = agent.ask("plan", json!({ "title": "Ep. 43", "items": [] }));
    let bare = ws.read_task(bare["task"].as_str().unwrap()).unwrap();
    assert!(bare.checklist.is_empty());
}

#[test]
fn a_plan_is_the_whole_checklist_of_the_task_the_conversation_works_on() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_project("Email", "").unwrap()));
    let ws = agent.ws();
    let made = agent.ask(
        "plan",
        json!({ "title": "Move the newsletter", "items": [{ "title": "Export" }, { "title": "Import" }, { "title": "Tell everyone" }] }),
    );
    let task = made["task"].as_str().unwrap().to_string();
    let id = |n: usize| made["items"][n]["id"].as_str().unwrap().to_string();
    let (export, import, tell) = (id(0), id(1), id(2));
    agent.ask("tick", json!({ "items": [export] }));

    // A later conversation on it: an item added, one renamed, one left out.
    agent.server.work_on(Some(task.clone()));
    let unknown = json!({ "items": [{ "id": "nothing", "title": "x" }] });
    assert!(
        agent
            .call("plan", unknown)
            .unwrap_err()
            .contains("doesn't fit the task")
    );
    let planned = agent.ask(
        "plan",
        json!({ "items": [{ "title": "Check the addresses" }, { "id": import, "title": "Import them" }, { "id": export, "title": "Export" }] }),
    );
    assert_eq!(planned["task"].as_str(), Some(task.as_str()));
    let read = ws.read_task(&task).unwrap();
    let items: Vec<_> = read
        .checklist
        .iter()
        .map(|item| (item.title.as_str(), item.done.is_some()))
        .collect();
    assert_eq!(
        items,
        [
            ("Check the addresses", false),
            ("Import them", false),
            ("Export", true)
        ]
    );
    assert!(read.item(&tell).is_none());
    assert_eq!(ws.list_tasks().unwrap().len(), 1);
}
