//! An agent making and changing itself: its name, skills (pages of its
//! own) and notes (`tools/itself.rs`).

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
        "create_project",
        "update_project",
        "make_skill",
        "read_skill",
        "add_secret",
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
    let git = Arc::new(crate::git::git());
    SyncEngine::init(git, dir.path(), SyncConfig::new("laptop"), Arc::new(SystemClock)).unwrap();
    for id in ["nosuchagent0", "../..", ""] {
        assert!(Server::open(dir.path(), For::Agent(id.into())).is_err(), "{id}");
    }
}

#[test]
fn a_new_agent_is_made_then_changed() {
    let mut agent = Agent::working_for(|_| For::NewProject);
    let names = tool_names(&mut agent);
    let own = [
        "create_project",
        "update_project",
        "make_skill",
        "read_skill",
        "add_secret",
        "update_notes",
        "report",
        "list_reports",
        "withdraw",
    ];
    assert!(names.ends_with(&own.map(String::from)));
    let skill = json!({ "title": "Check the hook", "text": "Read the first lines.\n\n" });
    for (tool, arguments) in [
        ("make_skill", skill.clone()),
        ("report", json!({ "name": "a", "title": "A" })),
    ] {
        assert_eq!(
            agent.call(tool, arguments).unwrap_err(),
            "Make the project first, with create_project."
        );
    }

    // The app's own skills can be read before the agent is made.
    let read = agent.ask("read_skill", json!({ "id": "sawmill/skills" }));
    assert_eq!(read["instructions"], crate::ai::skills::SKILLS.instructions());

    let made = agent.ask(
        "create_project",
        json!({ "name": " Script coach ", "description": "Helps write video scripts." }),
    );
    let id = made["id"].as_str().unwrap().to_string();
    let ws = agent.ws();
    let coach = ws.read_project(&id).unwrap();
    assert_eq!(
        (coach.name.as_str(), coach.description.as_str()),
        ("Script coach", "Helps write video scripts.")
    );
    // Once only, and then the tool isn't listed any more.
    assert!(
        agent
            .call("create_project", json!({ "name": "Another", "description": "" }))
            .is_err()
    );
    assert!(!tool_names(&mut agent).contains(&"create_project".to_string()));
    assert_eq!(ws.list_projects().unwrap(), std::slice::from_ref(&id));

    let made = agent.ask("make_skill", skill)["id"].as_str().unwrap().to_string();
    let written = ws.read_skill(&id, &made).unwrap();
    assert_eq!(written.title, "Check the hook");
    assert_eq!(written.instructions, "Read the first lines.\n");
    assert!(
        agent
            .call("make_skill", json!({ "title": " ", "text": "x" }))
            .is_err()
    );

    // A skill is a page of its own: changed, read and given pages under it
    // with the page tools.
    agent.ask(
        "update_page",
        json!({ "id": made, "text": "Read the first three lines." }),
    );
    let read = agent.call("read_page", json!({ "id": made })).unwrap();
    assert_eq!(read.last().unwrap(), "Read the first three lines.\n");
    let page = agent.ask(
        "create_page",
        json!({ "title": "Openings", "parent": made, "text": "Ask a question." }),
    );
    let pages = ws.skill_pages(&made).unwrap();
    assert_eq!(
        pages
            .iter()
            .map(|p| (p.id.as_str(), p.title.as_str()))
            .collect::<Vec<_>>(),
        [(page["id"].as_str().unwrap(), "Openings")]
    );
    assert_eq!(ws.list_skills(&id).unwrap().len(), 1);

    let read = agent.ask("read_skill", json!({ "id": "sawmill/scripts" }));
    assert_eq!(read["instructions"], crate::ai::skills::SCRIPTS.instructions());
    assert!(
        agent
            .call("read_skill", json!({ "id": made }))
            .unwrap_err()
            .contains("read_page")
    );

    agent.ask("update_project", json!({ "description": "Coaches scripts." }));
    assert_eq!(ws.read_project(&id).unwrap().description, "Coaches scripts.");
    assert!(agent.call("update_project", json!({ "name": " " })).is_err());
    assert!(agent.call("update_project", json!({})).is_err());
    assert_eq!(ws.read_project(&id).unwrap().name, "Script coach");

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

    // Each change committed whole, in the agent's own name once it's made.
    let by = "Script coach <script-coach@agents.invalid> |";
    let history = agent.history();
    assert!(history[0].starts_with(by) && history[0].ends_with("| Change project notes"));
    assert!(
        history
            .iter()
            .any(|line| line.ends_with("| Create project “Script coach”"))
    );
    assert!(
        history
            .iter()
            .any(|line| line.ends_with("| Add skill “Check the hook”"))
    );
}

#[test]
fn an_agent_changes_only_itself() {
    let mut other = None;
    let mut agent = Agent::working_for(|ws| {
        other = Some(ws.create_project("Email", "").unwrap());
        For::Agent(ws.create_project("Script coach", "").unwrap())
    });
    assert!(!tool_names(&mut agent).contains(&"create_project".to_string()));
    assert!(
        agent
            .call("create_project", json!({ "name": "Another", "description": "" }))
            .is_err()
    );
    agent.ask("update_project", json!({ "name": "Coach" }));
    agent.ask("update_notes", json!({ "add": "Be kind." }));
    let ws = agent.ws();
    let other = other.unwrap();
    assert_eq!(ws.read_project(&other).unwrap().name, "Email");
    assert_eq!(ws.read_notes(&other).unwrap(), "");
    assert_eq!(ws.list_projects().unwrap().len(), 2);
}

#[test]
fn an_agent_asks_for_a_secret_by_its_name_only() {
    let mut agent = Agent::working_for(|ws| For::Agent(ws.create_project("Books", "").unwrap()));
    let ws = agent.ws();
    let id = ws.list_projects().unwrap().remove(0);
    let added = agent.ask(
        "add_secret",
        json!({ "env": "MONEYBIRD_TOKEN", "name": "Moneybird API token" }),
    );
    assert!(added["next"].as_str().unwrap().contains("your page"));
    let secrets = ws.project_secrets(&id).unwrap();
    assert_eq!(secrets.len(), 1);
    assert_eq!(secrets[0].name, "Moneybird API token");
    for bad in [
        json!({ "env": "ANTHROPIC_API_KEY", "name": "Key" }),
        json!({ "env": "token", "name": "Key" }),
        json!({ "env": "BANK_KEY", "name": " " }),
    ] {
        assert!(agent.call("add_secret", bad).is_err());
    }
    assert_eq!(ws.project_secrets(&id).unwrap().len(), 1);
    assert!(agent.history()[0].ends_with("| Add secret MONEYBIRD_TOKEN"));
}

#[test]
fn an_agent_deletes_and_restores_only_its_own_skills() {
    let mut other = None;
    let mut agent = Agent::working_for(|ws| {
        other = Some(ws.create_project("Email", "").unwrap());
        For::Agent(ws.create_project("Script coach", "").unwrap())
    });
    let other = other.unwrap();
    let mine = agent.ask("make_skill", json!({ "title": "check-hook", "text": "Do it." }))["id"]
        .as_str()
        .unwrap()
        .to_string();
    // Listed, a skill names its project.
    let pages = agent.ask("list_pages", json!({}));
    let skill = pages
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == mine.as_str())
        .unwrap();
    assert_eq!(skill["kind"], "skill");
    assert!(skill["project"].is_string() && skill.get("agent").is_none());
    // Another agent's skill: its own and the person's to change.
    let ws = agent.ws();
    let theirs = agent
        .server
        .tools
        .engine()
        .edit("Their skill", |edit| {
            edit.workspace().create_skill(&other, "Reply", "")
        })
        .unwrap();
    for (tool, arguments) in [
        ("update_page", json!({ "id": theirs, "append": "x" })),
        ("create_page", json!({ "title": "Mine now", "parent": theirs })),
        ("delete_page", json!({ "id": theirs })),
        ("move_page", json!({ "id": theirs, "parent": mine })),
    ] {
        assert!(
            agent
                .call(tool, arguments)
                .unwrap_err()
                .contains("skill of the project “Email”"),
            "{tool}"
        );
    }
    // Its own skill stays under it.
    assert!(
        agent
            .call("move_page", json!({ "id": mine, "parent": null }))
            .unwrap_err()
            .contains("stays in its project")
    );
    agent
        .server
        .tools
        .engine()
        .edit("Delete it", |edit| edit.workspace().delete_page(&theirs))
        .unwrap();

    let deleted = agent.ask("delete_page", json!({ "id": mine }));
    assert_eq!(deleted["title"], "check-hook");
    assert!(ws.list_skills(&agent_id(&agent)).unwrap().is_empty());
    assert_eq!(
        agent.history()[0],
        "Script coach <script-coach@agents.invalid> | Move page “check-hook” to the Trash"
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
    assert!(ws.read_skill(&other, &theirs).is_err());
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
