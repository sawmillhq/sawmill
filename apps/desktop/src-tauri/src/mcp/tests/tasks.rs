//! Tasks as an agent meets them: its reports go to the task its
//! conversation works on, or make one, and it finishes its step
//! (`tools/tasks.rs`).

use docsync::tasks::By;
use serde_json::json;

use super::Agent;
use crate::mcp::For;

fn report(name: &str) -> serde_json::Value {
    json!({ "name": name, "title": format!("Reply {name}"), "needs": "Sending asks first" })
}

#[test]
fn a_conversation_without_a_task_makes_one_with_its_first_report() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_agent("Email", "").unwrap()));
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
    let (task, step) = (first["task"].as_str().unwrap(), first["step"].as_str().unwrap());
    let made = ws.read_task(task).unwrap();
    assert_eq!(made.title, "Reply anna");
    assert_eq!(made.by, Some(By::Agent(email.clone())));
    assert_eq!(made.steps[0].agent.as_deref(), Some(email.as_str()));
    let item = ws.read_item(&email, first["id"].as_str().unwrap()).unwrap();
    assert_eq!(
        (item.task.as_deref(), item.step.as_deref()),
        (Some(task), Some(step))
    );

    // The rest of the conversation works on it.
    let second = agent.ask("report", report("bert"));
    assert_eq!(
        (&second["task"], &second["step"]),
        (&first["task"], &first["step"])
    );
    assert_eq!(ws.list_tasks().unwrap().len(), 1);

    assert!(agent.call("finish", json!({ "result": " " })).is_err());
    assert!(
        agent
            .call("finish", json!({ "result": "Sent", "pages": ["nothing"] }))
            .is_err()
    );
    agent.ask("finish", json!({ "result": "2 replies sent" }));
    let done = ws.read_task(task).unwrap().steps[0].done.clone().unwrap();
    assert_eq!(
        (done.result.as_str(), done.by),
        ("2 replies sent", Some(By::Agent(email)))
    );
    assert!(
        agent.history()[0].ends_with("| Finish “Reply anna”"),
        "{:?}",
        agent.history()
    );
}

#[test]
fn a_report_goes_to_the_task_the_conversation_works_on() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_agent("Email", "").unwrap()));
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
    assert_eq!(
        (reported["task"].as_str(), reported["step"].as_str()),
        (Some(on.task.as_str()), Some(on.step.as_str()))
    );
    assert_eq!(ws.list_tasks().unwrap().len(), 1);

    // A later conversation without one, updating that item, carries on in its task.
    agent.server.work_on(None);
    let again = agent.ask("report", report("anna"));
    assert_eq!(again["task"].as_str(), Some(on.task.as_str()));
    assert_eq!(ws.list_tasks().unwrap().len(), 1);
}

#[test]
fn a_plan_makes_a_task_of_several_steps_in_a_conversation_without_one() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_agent("Script coach", "").unwrap()));
    let ws = agent.ws();
    let For::Agent(coach) = agent.server.tools.who().clone() else {
        unreachable!()
    };
    let editor = ws.create_agent("Video editor", "").unwrap();
    let cut = ws.create_skill(&editor, "Rough cut", "").unwrap();
    let steps = json!([
        { "title": "Record", "who": "person" },
        { "title": " Script\n check " },
        { "title": "Edit", "who": "video editor", "skill": "rough cut" },
    ]);

    // It needs a title, a step of the agent's own, and agents and skills the workspace has.
    let failed = |agent: &mut Agent, args: serde_json::Value| agent.call("plan", args).unwrap_err();
    assert!(failed(&mut agent, json!({ "steps": steps })).contains("“title”"));
    assert!(failed(&mut agent, json!({ "title": "Ep. 42", "steps": [] })).contains("“steps”"));
    let none_own = json!({ "title": "Ep. 42", "steps": [{ "title": "Record", "who": "person" }] });
    assert!(failed(&mut agent, none_own).contains("yours"));
    let unknown = json!({ "title": "Ep. 42", "steps": [{ "title": "Edit", "who": "Nobody" }] });
    let said = failed(&mut agent, unknown);
    assert!(said.contains("“Script coach”, “Video editor”"), "{said}");
    let no_skill = json!({ "title": "Ep. 42", "steps": [{ "title": "Edit", "who": "Video editor", "skill": "Colour" }] });
    assert!(failed(&mut agent, no_skill).contains("“Rough cut”"));
    let persons =
        json!({ "title": "Ep. 42", "steps": [{ "title": "Record", "who": "person", "skill": "Rough cut" }] });
    assert!(failed(&mut agent, persons).contains("person's step"));
    assert!(ws.list_tasks().unwrap().is_empty());

    let made = agent.ask("plan", json!({ "title": "Ep. 42", "steps": steps }));
    let task = ws.read_task(made["task"].as_str().unwrap()).unwrap();
    assert_eq!(task.title, "Ep. 42");
    assert_eq!(task.by, Some(By::Agent(coach.clone())));
    let steps: Vec<_> = task
        .steps
        .iter()
        .map(|s| (s.title.as_str(), s.agent.as_deref(), s.skill.as_deref()))
        .collect();
    assert_eq!(
        steps,
        [
            ("Record", None, None),
            ("Script check", Some(coach.as_str()), None),
            ("Edit", Some(editor.as_str()), Some(cut.as_str())),
        ]
    );
    // The conversation works on its own step, which it finishes.
    assert_eq!(made["step"].as_str(), Some(task.steps[1].id.as_str()));
    assert_eq!(
        made["steps"][2],
        json!({ "id": task.steps[2].id, "title": "Edit" })
    );
    assert!(
        agent.history()[0].ends_with("| Plan “Ep. 42”"),
        "{:?}",
        agent.history()
    );
    agent.ask("finish", json!({ "result": "Tightened the hook" }));
    let task = ws.read_task(&task.id).unwrap();
    assert!(task.steps[1].done.is_some() && task.steps[0].done.is_none());
}

#[test]
fn a_plan_changes_the_steps_that_are_not_done_and_keeps_its_own() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_agent("Email", "").unwrap()));
    let ws = agent.ws();
    let For::Agent(email) = agent.server.tools.who().clone() else {
        unreachable!()
    };
    let made = agent.ask(
        "plan",
        json!({ "title": "Move the newsletter", "steps": [{ "title": "Export" }, { "title": "Import" }, { "title": "Tell everyone" }] }),
    );
    let task = made["task"].as_str().unwrap().to_string();
    let id = |n: usize| made["steps"][n]["id"].as_str().unwrap().to_string();
    let (export, import, tell) = (id(0), id(1), id(2));
    agent.ask("finish", json!({ "result": "412 addresses" }));

    // A later conversation on "Import": a step before it, "Tell everyone" left out.
    agent.server.work_on(Some(crate::tasks::OnTask {
        task: task.clone(),
        step: import.clone(),
    }));
    let without_own = json!({ "steps": [{ "title": "Check the addresses", "who": "person" }] });
    assert!(agent.call("plan", without_own).unwrap_err().contains(&import));
    let done_again =
        json!({ "steps": [{ "id": export, "title": "Export again" }, { "id": import, "title": "Import" }] });
    assert!(
        agent
            .call("plan", done_again)
            .unwrap_err()
            .contains("done or skipped")
    );
    let planned = agent.ask(
        "plan",
        json!({ "steps": [{ "title": "Check the addresses", "who": "person" }, { "id": import, "title": "Import them" }] }),
    );
    assert_eq!(
        (planned["task"].as_str(), planned["step"].as_str()),
        (Some(task.as_str()), Some(import.as_str()))
    );
    let read = ws.read_task(&task).unwrap();
    let steps: Vec<_> = read
        .steps
        .iter()
        .map(|s| (s.title.as_str(), s.agent.as_deref(), s.done.is_some()))
        .collect();
    assert_eq!(
        steps,
        [
            ("Export", Some(email.as_str()), true),
            ("Check the addresses", None, false),
            ("Import them", Some(email.as_str()), false),
        ]
    );
    assert!(read.step(&tell).is_none());
    assert_eq!(ws.list_tasks().unwrap().len(), 1);

    // Once its own step is done, the plan is what's left.
    agent.ask("finish", json!({ "result": "412 imported" }));
    agent.ask(
        "plan",
        json!({ "steps": [{ "title": "Send a test", "who": "person" }] }),
    );
    let titles: Vec<String> = ws
        .read_task(&task)
        .unwrap()
        .steps
        .into_iter()
        .map(|s| s.title)
        .collect();
    assert_eq!(titles, ["Export", "Import them", "Send a test"]);
}
