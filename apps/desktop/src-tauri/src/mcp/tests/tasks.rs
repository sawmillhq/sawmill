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
    assert!(agent.call("finish", json!({ "result": "Done" })).is_err());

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
