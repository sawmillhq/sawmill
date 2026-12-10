//! An agent making and changing itself: its name, skills with the pages
//! beside them, and notes (`tools/itself.rs`).

use std::sync::Arc;

use docsync::{SyncConfig, SyncEngine, SystemClock};
use serde_json::json;

use super::{Agent, For, Server};

/// The names of the tools the server lists.
fn tool_names(agent: &mut Agent) -> Vec<String> {
    let tools = agent.request("tools/list", json!({}));
    tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap().to_string())
        .collect()
}

#[test]
fn only_an_agent_can_change_itself() {
    let mut anyone = Agent::new();
    let names = tool_names(&mut anyone);
    let own = [
        "create_agent",
        "update_agent",
        "write_skill",
        "read_skill",
        "write_skill_page",
        "delete_skill",
        "update_notes",
        "report",
        "list_reports",
        "withdraw",
    ];
    for tool in own {
        assert!(!names.iter().any(|name| name == tool), "{tool}");
        let reply = anyone.request("tools/call", json!({ "name": tool, "arguments": {} }));
        assert_eq!(reply["error"]["code"], -32602, "{tool}");
    }

    // Only an agent of the workspace, by an id that names its folder.
    let dir = tempfile::tempdir().unwrap();
    let git = Arc::new(crate::git::find_git().unwrap());
    SyncEngine::init(git, dir.path(), SyncConfig::new("laptop"), Arc::new(SystemClock)).unwrap();
    for id in ["nosuchagent0", "../..", ""] {
        assert!(Server::open(dir.path(), For::Agent(id.into())).is_err(), "{id}");
    }
}

#[test]
fn a_new_agent_is_made_then_changed() {
    let mut agent = Agent::working_for(|_| For::NewAgent);
    let names = tool_names(&mut agent);
    let own = [
        "create_agent",
        "update_agent",
        "write_skill",
        "read_skill",
        "write_skill_page",
        "delete_skill",
        "update_notes",
        "report",
        "list_reports",
        "withdraw",
    ];
    assert!(names.ends_with(&own.map(String::from)));
    let skill = json!({
        "id": "check-hook",
        "title": "Check the hook",
        "description": "Checks a script's first lines.",
        "instructions": "Read the first lines.\n\n",
    });
    for (tool, arguments) in [
        ("write_skill", skill.clone()),
        ("report", json!({ "name": "a", "title": "A" })),
    ] {
        assert_eq!(
            agent.call(tool, arguments).unwrap_err(),
            "Make the agent first, with create_agent."
        );
    }

    // The app's own skills can be read before the agent is made.
    let read = agent.ask("read_skill", json!({ "id": "sawmill/skills" }));
    assert_eq!(read["instructions"], crate::ai::skills::SKILLS.instructions());

    let made = agent.ask(
        "create_agent",
        json!({ "name": " Script coach ", "description": "Helps write video scripts." }),
    );
    let id = made["id"].as_str().unwrap().to_string();
    let ws = agent.ws();
    let coach = ws.read_agent(&id).unwrap();
    assert_eq!(
        (coach.name.as_str(), coach.description.as_str()),
        ("Script coach", "Helps write video scripts.")
    );
    // Once only, and then the tool isn't listed any more.
    assert!(
        agent
            .call("create_agent", json!({ "name": "Another", "description": "" }))
            .is_err()
    );
    assert!(!tool_names(&mut agent).contains(&"create_agent".to_string()));
    assert_eq!(ws.list_agents().unwrap(), std::slice::from_ref(&id));

    assert_eq!(agent.ask("write_skill", skill.clone())["new"], true);
    let written = ws.read_skill(&id, "check-hook").unwrap();
    assert_eq!(written.title, "Check the hook");
    assert_eq!(written.instructions, "Read the first lines.\n");
    let mut skill = skill;
    skill["instructions"] = json!("Read the first three lines.");
    assert_eq!(agent.ask("write_skill", skill.clone())["new"], false);
    assert_eq!(ws.list_skills(&id).unwrap().len(), 1);
    let mut long = skill.clone();
    long["description"] = json!("x".repeat(1025));
    assert!(
        agent
            .call("write_skill", long)
            .unwrap_err()
            .contains("at most 1024")
    );
    skill["id"] = json!("Check Hook");
    assert!(
        agent
            .call("write_skill", skill)
            .unwrap_err()
            .contains("can't be a skill's id")
    );

    // Pages beside the skill, for what its steps point to.
    let page = json!({ "id": "check-hook", "page": "reference/openings.md", "text": "Ask a question.\n\n" });
    assert_eq!(agent.ask("write_skill_page", page.clone())["new"], true);
    assert_eq!(agent.ask("write_skill_page", page)["new"], false);
    assert_eq!(
        ws.read_skill_page(&id, "check-hook", "reference/openings.md")
            .unwrap(),
        "Ask a question.\n"
    );
    for (path, wrong) in [
        ("../notes.md", "can't name a page"),
        ("SKILL.md", "can't name a page"),
    ] {
        let page = json!({ "id": "check-hook", "page": path, "text": "x" });
        assert!(
            agent.call("write_skill_page", page).unwrap_err().contains(wrong),
            "{path}"
        );
    }
    let page = json!({ "id": "nothing", "page": "a.md", "text": "x" });
    assert!(
        agent
            .call("write_skill_page", page)
            .unwrap_err()
            .contains("no skill")
    );
    let read = agent.ask("read_skill", json!({ "id": "sawmill/scripts" }));
    assert_eq!(read["instructions"], crate::ai::skills::SCRIPTS.instructions());
    let read = agent.ask("read_skill", json!({ "id": "check-hook" }));
    assert_eq!(read["instructions"], "Read the first three lines.\n");
    assert_eq!(
        read["pages"],
        json!([{ "page": "reference/openings.md", "title": "Openings" }])
    );
    let read = agent.ask(
        "read_skill",
        json!({ "id": "check-hook", "page": "reference/openings.md" }),
    );
    assert_eq!(read["text"], "Ask a question.\n");
    assert!(
        agent
            .call("read_skill", json!({ "id": "check-hook", "page": "../notes.md" }))
            .unwrap_err()
            .contains("has no page")
    );

    agent.ask("update_agent", json!({ "description": "Coaches scripts." }));
    assert_eq!(ws.read_agent(&id).unwrap().description, "Coaches scripts.");
    assert!(agent.call("update_agent", json!({ "name": " " })).is_err());
    assert!(agent.call("update_agent", json!({})).is_err());
    assert_eq!(ws.read_agent(&id).unwrap().name, "Script coach");

    agent.ask("update_notes", json!({ "add": "Keep it short." }));
    agent.ask("update_notes", json!({ "add": "No emoji." }));
    assert_eq!(ws.read_notes(&id).unwrap(), "- Keep it short.\n- No emoji.\n");
    agent.ask("update_notes", json!({ "text": "- No emoji." }));
    assert_eq!(ws.read_notes(&id).unwrap(), "- No emoji.\n");
    assert!(agent.call("update_notes", json!({})).is_err());
    assert!(
        agent
            .call("update_notes", json!({ "add": "a", "text": "b" }))
            .is_err()
    );

    // Each change committed whole, in the agent's name.
    let by = "Claude Code <";
    let history = agent.history();
    assert!(history[0].starts_with(by) && history[0].ends_with("| Change agent notes"));
    assert!(
        history
            .iter()
            .any(|line| line.ends_with("| Create agent “Script coach”"))
    );
    assert!(
        history
            .iter()
            .any(|line| line.ends_with("| Write skill “Check the hook”"))
    );
}

#[test]
fn an_agent_changes_only_itself() {
    let mut other = None;
    let mut agent = Agent::working_for(|ws| {
        other = Some(ws.create_agent("Email", "").unwrap());
        For::Agent(ws.create_agent("Script coach", "").unwrap())
    });
    assert!(!tool_names(&mut agent).contains(&"create_agent".to_string()));
    assert!(
        agent
            .call("create_agent", json!({ "name": "Another", "description": "" }))
            .is_err()
    );
    agent.ask("update_agent", json!({ "name": "Coach" }));
    agent.ask("update_notes", json!({ "add": "Be kind." }));
    let ws = agent.ws();
    let other = other.unwrap();
    assert_eq!(ws.read_agent(&other).unwrap().name, "Email");
    assert_eq!(ws.read_notes(&other).unwrap(), "");
    assert_eq!(ws.list_agents().unwrap().len(), 2);
}

#[test]
fn an_agent_deletes_and_restores_only_its_own_skills() {
    let mut other = None;
    let mut agent = Agent::working_for(|ws| {
        other = Some(ws.create_agent("Email", "").unwrap());
        For::Agent(ws.create_agent("Script coach", "").unwrap())
    });
    let other = other.unwrap();
    let skill = |id: &str| json!({ "id": id, "title": id, "description": "", "instructions": "Do it." });
    agent.ask("write_skill", skill("check-hook"));
    // Another agent's skill, deleted by the person.
    let ws = agent.ws();
    let theirs = docsync::agent::Skill {
        id: "reply".into(),
        title: "Reply".into(),
        description: String::new(),
        instructions: String::new(),
    };
    let engine = agent.server.tools.engine();
    engine
        .edit("Their skill", |edit| {
            edit.workspace().write_skill(&other, &theirs)
        })
        .unwrap();
    engine
        .edit("Delete it", |edit| edit.workspace().delete_skill(&other, "reply"))
        .unwrap();

    assert!(agent.call("delete_skill", json!({ "id": "reply" })).is_err());
    let deleted = agent.ask("delete_skill", json!({ "id": "check-hook" }));
    assert_eq!(deleted["title"], "check-hook");
    assert!(ws.list_skills(&agent_id(&agent)).unwrap().is_empty());
    assert_eq!(
        agent.history()[0],
        "Claude Code <claude-code@agents.invalid> | Move skill “check-hook” to the Trash"
    );

    let trash = agent.ask("list_trash", json!({}))["items"].clone();
    let key = |title: &str| {
        trash
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["title"] == title)
            .unwrap()["key"]
            .clone()
    };
    assert!(
        agent
            .call("restore_from_trash", json!({ "key": key("Reply") }))
            .is_err()
    );
    assert_eq!(
        agent.ask("list_trash", json!({ "query": "REP" }))["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let restored = agent.ask("restore_from_trash", json!({ "key": key("check-hook") }));
    assert_eq!(
        (restored["kind"].as_str(), restored["parent_title"].as_str()),
        (Some("skill"), Some("Script coach"))
    );
    assert_eq!(ws.list_skills(&agent_id(&agent)).unwrap().len(), 1);
    assert!(ws.read_skill(&other, "reply").is_err());
    assert!(
        agent
            .call("restore_from_trash", json!({ "key": "nothing" }))
            .is_err()
    );
}

fn agent_id(agent: &Agent) -> String {
    match agent.server.tools.who() {
        For::Agent(id) => id.clone(),
        _ => panic!("not an agent's server"),
    }
}
