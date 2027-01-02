use super::*;
use crate::ai::INSTRUCTIONS;
use crate::ai::models::Asked;

fn read(lines: &[&str]) -> (Vec<Event>, Stream) {
    let mut events = Vec::new();
    let mut stream = Stream::default();
    for line in lines {
        stream.line(line, &mut |event| events.push(event));
    }
    (events, stream)
}

fn text(text: &str) -> Event {
    Event::Text { text: text.into() }
}

#[test]
fn fast_mode_left_off_is_said_only_when_it_was_asked_for() {
    let result = r#"{"type":"result","result":"Hi","fast_mode_state":"off","fast_mode_disabled_reason":"extra_usage_disabled"}"#;
    assert!(read(&[result]).0.is_empty());
    let mut events = Vec::new();
    let mut stream = Stream {
        fast: true,
        ..Stream::default()
    };
    stream.line(result, &mut |event| events.push(event));
    let [Event::Notice { text }] = &events[..] else {
        panic!("{events:?}")
    };
    assert!(text.contains("usage credits"), "{text}");
    let on = result.replace(r#""off""#, r#""on""#);
    let mut events = Vec::new();
    stream.line(&on, &mut |event| events.push(event));
    assert!(events.is_empty());
}

const DONE: Finished = Finished {
    success: true,
    stderr: String::new(),
};

#[test]
fn a_signed_in_account_is_ready() {
    let status = status_from(
        "2.1.332".into(),
        r#"{"loggedIn": true, "authMethod": "claude.ai", "email": "ada@example.com", "subscriptionType": "pro"}"#,
    );
    assert_eq!(
        status,
        Status::Ready {
            version: "2.1.332".into(),
            account: Some("ada@example.com".into()),
            plan: Some("Claude Pro".into()),
        }
    );
    // An API key has no plan and no name.
    let status = status_from("2.1.332".into(), r#"{"loggedIn": true, "authMethod": "apiKey"}"#);
    assert_eq!(
        status,
        Status::Ready {
            version: "2.1.332".into(),
            account: None,
            plan: None,
        }
    );
}

#[test]
fn signed_out_or_too_old_to_say() {
    assert_eq!(
        status_from("2.1.332".into(), r#"{"loggedIn": false, "authMethod": "none"}"#),
        Status::SignedOut {
            version: "2.1.332".into()
        }
    );
    let status = status_from("1.0.0".into(), "error: unknown command 'auth'");
    assert!(matches!(status, Status::Broken { problem } if problem.contains("1.0.0")));
}

/// The lines Claude Code 2.1 printed for a question that took a tool,
/// shortened.
#[test]
fn an_answer_arrives_in_pieces_with_its_tools() {
    let (events, stream) = read(&[
        r#"{"type":"system","subtype":"init","session_id":"session-1","tools":["mcp__sawmill__list_pages"],"mcp_servers":[{"name":"sawmill","status":"connected"}]}"#,
        r#"{"type":"stream_event","event":{"type":"message_start","message":{"role":"assistant","content":[]}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Let me look."}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"mcp__sawmill__list_pages","input":{}}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":""}}}"#,
        r#"{"type":"assistant","message":{"content":[{"type":"text","text":"Let me look."}]}}"#,
        r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_1","name":"mcp__sawmill__read_page","input":{"id":"abc"}}]}}"#,
        r#"{"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_1","type":"tool_result","content":[{"type":"text","text":"{\"id\":\"abc\"}"},{"type":"text","text":"Its text."}]}]}}"#,
        r#"{"type":"stream_event","event":{"type":"message_start","message":{"role":"assistant","content":[]}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":""}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"It has "}}}"#,
        r#"{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"3 pages."}}}"#,
        r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}"#,
        r#"{"type":"result","subtype":"success","is_error":false,"result":"It has 3 pages.","num_turns":2}"#,
    ]);
    assert_eq!(
        events,
        [
            Event::Conversation {
                id: "session-1".into()
            },
            text("Let me look."),
            Event::Tool {
                id: "toolu_1".into(),
                name: "read_page".into(),
                input: json!({"id": "abc"}),
            },
            Event::ToolDone {
                id: "toolu_1".into(),
                failed: false,
                result: "{\"id\":\"abc\"}\nIts text.".into(),
            },
            text("\n\n"),
            text("It has "),
            text("3 pages."),
        ]
    );
    assert_eq!(stream.finish(&DONE).unwrap().text, "It has 3 pages.");
}

#[test]
fn what_the_person_said_meanwhile_is_heard_when_it_is_taken_in() {
    let (events, _) = read(&[
        r#"{"type":"user","isReplay":true,"message":{"role":"user","content":"Read the repo"}}"#,
        r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]}}"#,
        r#"{"type":"user","isReplay":true,"message":{"role":"user","content":[{"type":"text","text":"In French"}]}}"#,
    ]);
    // The question itself coming back isn't something heard meanwhile.
    assert_eq!(
        events,
        [
            Event::ToolDone {
                id: "t1".into(),
                failed: false,
                result: "ok".into(),
            },
            Event::Heard {
                text: "In French".into()
            },
        ]
    );
}

#[test]
fn a_signed_out_claude_says_where_to_sign_in() {
    let (events, stream) = read(&[
        r#"{"type":"assistant","message":{"model":"<synthetic>","content":[{"type":"text","text":"Not logged in · Please run /login"}]},"error":"authentication_failed"}"#,
        r#"{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login"}"#,
    ]);
    assert!(events.is_empty());
    assert_eq!(stream.finish(&DONE).unwrap_err(), SIGNED_OUT);
}

/// The reply to a request to read `/notes/a.md` with what Claude Code
/// suggests allowing too, once the person answered `reply`.
fn replied(reply: Reply) -> Value {
    let request = json!({
        "subtype": "can_use_tool",
        "tool_name": "Read",
        "input": {"file_path": "/notes/a.md"},
        "permission_suggestions": [
            {"type": "addRules", "rules": [{"toolName": "Read", "ruleContent": "//notes/**"}],
             "behavior": "allow", "destination": "localSettings"},
            {"type": "addRules", "rules": [{"toolName": "Bash", "ruleContent": "ls:*"}],
             "behavior": "allow", "destination": "session"},
            {"type": "setMode", "mode": "acceptEdits", "destination": "session"},
        ],
    });
    let stop = Stop::default();
    stop.answer("r1", reply);
    let line = super::reply("r1", &request, &stop, &mut |_| {});
    let reply: Value = serde_json::from_str(&line).unwrap();
    reply["response"]["response"].clone()
}

#[test]
fn a_yes_to_reading_a_file_covers_its_folder_for_the_conversation() {
    assert_eq!(
        replied(Reply::Yes)["updatedPermissions"],
        json!([{"type": "addRules", "rules": [{"toolName": "Read", "ruleContent": "//notes/**"}],
                "behavior": "allow", "destination": "session"}])
    );
    let folder = replied(Reply::Folder("/notes".into()));
    assert_eq!(folder["behavior"], "allow");
    assert_eq!(
        folder["updatedPermissions"],
        json!([{"type": "addDirectories", "directories": ["/notes"], "destination": "session"}])
    );
    let no = replied(Reply::No);
    assert_eq!(no["behavior"], "deny");
    assert!(no.get("updatedPermissions").is_none());
}

#[test]
fn a_tool_that_failed_says_so() {
    let (events, _) = read(&[
        r#"{"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_2","type":"tool_result","is_error":true,"content":"No page has the id “x”."}]}}"#,
    ]);
    assert_eq!(
        events,
        [Event::ToolDone {
            id: "toolu_2".into(),
            failed: true,
            result: "No page has the id “x”.".into(),
        }]
    );
}

#[test]
fn a_failure_gives_claudes_own_reason() {
    let (_, stream) =
        read(&[r#"{"type":"result","subtype":"success","is_error":true,"result":"Usage limit reached"}"#]);
    assert_eq!(stream.finish(&DONE).unwrap_err(), "Usage limit reached");
}

#[test]
fn ending_without_a_result_gives_what_it_printed_last() {
    let (_, stream) = read(&["Warning: something", "not json at all"]);
    let ended = Finished {
        success: false,
        stderr: "first\nerror: unknown option '--tools'\n\n".into(),
    };
    assert_eq!(
        stream.finish(&ended).unwrap_err(),
        "Claude Code stopped without an answer: error: unknown option '--tools'"
    );
}

/// A stand-in for `claude` that answers like the real one, to check
/// what the app starts it with.
#[cfg(unix)]
mod with_a_program {
    use super::*;
    use crate::ai::device::{Access, Folder};
    use crate::projects::secrets::Secret;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    const SCRIPT: &str = r#"#!/bin/sh
here=$(dirname "$0")
case "$1 $2" in
  "--version ") echo "$(cat "$here/version") (Claude Code)" ;;
  "auth status") cat "$here/auth.json"; [ -f "$here/signed-in" ] ;;
  "auth login") touch "$here/signed-in"; echo '{"loggedIn": true, "email": "ada@example.com", "subscriptionType": "max"}' > "$here/auth.json" ;;
  *)
    printf '%s\0' "$@" > "$here/arguments"
    echo run >> "$here/runs"
    pwd > "$here/folder"
    printf '%s' "${BOOKS_TOKEN-unset}" > "$here/secret"
    read -r question
    printf '%s' "$question" > "$here/question"
    case " $* " in *" --resume gone "*)
      echo "No conversation found with session ID: gone" >&2
      echo '{"type":"result","subtype":"error_during_execution","is_error":true,"session_id":"gone"}'
      exit 1 ;;
    esac
    echo '{"type":"system","subtype":"init","session_id":"session-1"}'
    case " $* " in *" --permission-prompt-tool "*)
      echo '{"type":"control_request","request_id":"req-1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"ls"},"description":"List the files"}}'
      read -r reply
      printf '%s' "$reply" > "$here/reply" ;;
    esac
    echo '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello!"}}}'
    echo '{"type":"result","subtype":"success","is_error":false,"result":"Hello!"}'
    # Like Claude Code, it waits for another question until stdin closes.
    read -r more || true
    ;;
esac
"#;

    struct Installed {
        dir: tempfile::TempDir,
        claude: ClaudeCode,
    }

    fn install() -> Installed {
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("claude");
        fs::write(&program, SCRIPT).unwrap();
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(dir.path().join("auth.json"), r#"{"loggedIn": false}"#).unwrap();
        fs::write(dir.path().join("version"), "9.9.9").unwrap();
        wait_until_runnable(&program);
        Installed {
            claude: ClaudeCode {
                program: Some(program),
            },
            dir,
        }
    }

    /// On Linux a process another test forks while the script is still open
    /// for writing holds that handle until it execs, and running the script
    /// meanwhile fails with "Text file busy" (ETXTBSY), which `find()` would
    /// take as Claude Code missing. Wait until it runs.
    fn wait_until_runnable(program: &Path) {
        const TEXT_FILE_BUSY: i32 = 26;
        for _ in 0..200 {
            match std::process::Command::new(program).arg("--version").output() {
                Err(e) if e.raw_os_error() == Some(TEXT_FILE_BUSY) => {
                    std::thread::sleep(std::time::Duration::from_millis(10));
                }
                result => {
                    result.unwrap();
                    return;
                }
            }
        }
        panic!("{} stayed busy", program.display());
    }

    #[test]
    fn missing_when_the_program_is_not_there() {
        let claude = ClaudeCode {
            program: Some("/no/such/claude".into()),
        };
        assert_eq!(claude.status(), Status::Missing);
        assert_eq!(claude.sign_in(&Stop::default()).unwrap_err(), NOT_FOUND);
    }

    #[test]
    fn signing_in_makes_it_ready() {
        let installed = install();
        assert_eq!(
            installed.claude.status(),
            Status::SignedOut {
                version: "9.9.9".into()
            }
        );
        installed.claude.sign_in(&Stop::default()).unwrap();
        assert_eq!(
            installed.claude.status(),
            Status::Ready {
                version: "9.9.9".into(),
                account: Some("ada@example.com".into()),
                plan: Some("Claude Max".into()),
            }
        );
    }

    impl Installed {
        fn saved(&self, name: &str) -> String {
            fs::read_to_string(self.dir.path().join(name)).unwrap()
        }

        /// What the program was last started with.
        fn arguments(&self) -> Vec<String> {
            // One after another, ended by a NUL each: an argument may hold lines.
            self.saved("arguments")
                .split_terminator('\0')
                .map(str::to_string)
                .collect()
        }

        fn ask(&self, request: &Request) -> (Answer, Vec<Event>) {
            let mut events = Vec::new();
            let answer = self
                .claude
                .ask(request, &Stop::default(), &mut |event| events.push(event))
                .unwrap();
            (answer, events)
        }
    }

    fn request(workspace: &Path, conversation: Conversation) -> Request {
        Request {
            prompt: "How many pages are there?".into(),
            instructions: INSTRUCTIONS.as_str().into(),
            tools: true,
            agent: None,
            workspace: workspace.to_path_buf(),
            device: None,
            conversation,
            record: None,
            task: None,
            model: Default::default(),
        }
    }

    fn after<'a>(arguments: &'a [String], flag: &str) -> &'a str {
        &arguments[arguments.iter().position(|a| a == flag).unwrap() + 1]
    }

    #[test]
    fn a_model_and_effort_are_named_only_when_chosen() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        installed.ask(&request(workspace.path(), Conversation::Once));
        assert!(!installed.arguments().iter().any(|a| a == "--model"));
        assert!(!installed.arguments().iter().any(|a| a == "--effort"));
        assert!(!installed.arguments().iter().any(|a| a == "--settings"));
        let opus = Request {
            model: Asked {
                model: Some("opus".into()),
                effort: Some("high".into()),
                fast: true,
            },
            ..request(workspace.path(), Conversation::Once)
        };
        installed.ask(&opus);
        assert_eq!(after(&installed.arguments(), "--model"), "opus");
        assert_eq!(after(&installed.arguments(), "--effort"), "high");
        assert_eq!(
            after(&installed.arguments(), "--settings"),
            r#"{"fastMode":true}"#
        );
    }

    #[test]
    fn a_question_goes_in_with_only_the_workspaces_tools() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let (answer, events) = installed.ask(&request(workspace.path(), Conversation::Once));
        assert_eq!(answer.text, "Hello!");
        assert_eq!(
            events,
            [
                Event::Conversation {
                    id: "session-1".into()
                },
                text("Hello!")
            ]
        );

        let question: Value = serde_json::from_str(&installed.saved("question")).unwrap();
        assert_eq!(
            question,
            json!({"type": "user", "message": {"role": "user", "content": "How many pages are there?"}})
        );
        assert_eq!(
            fs::canonicalize(installed.saved("folder").trim()).unwrap(),
            fs::canonicalize(workspace.path()).unwrap()
        );

        let arguments = installed.arguments();
        // No built-in tools, and no servers but the app's own.
        assert_eq!(after(&arguments, "--tools"), "");
        assert_eq!(after(&arguments, "--permission-mode"), "dontAsk");
        assert!(!arguments.iter().any(|a| a == "--permission-prompt-tool"));
        assert!(arguments.iter().any(|a| a == "--strict-mcp-config"));
        assert_eq!(after(&arguments, "--allowedTools"), "mcp__sawmill");
        let servers: Value = serde_json::from_str(after(&arguments, "--mcp-config")).unwrap();
        let server = &servers["mcpServers"]["sawmill"];
        assert_eq!(
            server["command"],
            std::env::current_exe().unwrap().to_str().unwrap()
        );
        assert_eq!(server["args"], json!(["mcp", workspace.path()]));
        assert_eq!(after(&arguments, "--system-prompt"), *INSTRUCTIONS);
        // A question on its own leaves no session behind.
        assert!(arguments.iter().any(|a| a == "--no-session-persistence"));

        // An agent's server, which has its own tools too.
        let mut request = request(workspace.path(), Conversation::Once);
        request.agent = Some("abc".into());
        installed.ask(&request);
        let arguments = installed.arguments();
        let servers: Value = serde_json::from_str(after(&arguments, "--mcp-config")).unwrap();
        assert_eq!(
            servers["mcpServers"]["sawmill"]["args"],
            json!(["mcp", workspace.path(), "--agent", "abc"])
        );
    }

    #[test]
    fn without_tools_it_gets_no_server_and_its_own_instructions() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let mut request = request(workspace.path(), Conversation::Once);
        request.tools = false;
        request.instructions = "Rewrite the text.".into();
        let (answer, _) = installed.ask(&request);
        assert_eq!(answer.text, "Hello!");

        let arguments = installed.arguments();
        assert_eq!(after(&arguments, "--tools"), "");
        assert!(arguments.iter().any(|a| a == "--strict-mcp-config"));
        assert!(!arguments.iter().any(|a| a == "--mcp-config"));
        assert!(!arguments.iter().any(|a| a == "--allowedTools"));
        assert_eq!(after(&arguments, "--system-prompt"), "Rewrite the text.");
    }

    #[test]
    fn a_conversation_is_kept_and_continued() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        installed.ask(&request(workspace.path(), Conversation::New));
        let arguments = installed.arguments();
        assert!(!arguments.iter().any(|a| a == "--no-session-persistence"));
        assert!(!arguments.iter().any(|a| a == "--resume"));

        installed.ask(&request(
            workspace.path(),
            Conversation::Continue("session-1".into()),
        ));
        let arguments = installed.arguments();
        assert_eq!(after(&arguments, "--resume"), "session-1");
        assert!(!arguments.iter().any(|a| a == "--no-session-persistence"));
    }

    #[test]
    fn a_continued_conversation_gets_the_instructions_as_they_are_now() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let mut request = request(workspace.path(), Conversation::Continue("session-1".into()));
        request.instructions = "Changed since.".into();
        for (version, takes_it) in [("2.1.252", false), ("2.1.257", true), ("2.2.0", true)] {
            fs::write(installed.dir.path().join("version"), version).unwrap();
            installed.ask(&request);
            let arguments = installed.arguments();
            assert_eq!(after(&arguments, "--system-prompt"), "Changed since.");
            // An older one refuses the option, and has no need of it.
            let given = arguments.iter().any(|a| a == "--system-prompt-snapshot");
            assert_eq!(given, takes_it, "{version}");
            if takes_it {
                assert_eq!(after(&arguments, "--system-prompt-snapshot"), "off");
            }
        }
    }

    #[test]
    fn a_conversation_that_is_gone_starts_again() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let (answer, events) =
            installed.ask(&request(workspace.path(), Conversation::Continue("gone".into())));
        assert_eq!(answer.text, "Hello!");
        assert_eq!(
            events[0],
            Event::Conversation {
                id: "session-1".into()
            }
        );
        assert_eq!(installed.saved("runs").lines().count(), 2);
        assert!(!installed.arguments().iter().any(|a| a == "--resume"));
    }

    #[test]
    fn an_agent_uses_the_device_and_asks_the_person_first() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let videos = tempfile::tempdir().unwrap();
        let sounds = tempfile::tempdir().unwrap();
        let home = workspace
            .path()
            .join(".docsync")
            .join("projects")
            .join("abc")
            .join("work");
        let mut request = request(workspace.path(), Conversation::New);
        let folder = |path: &Path, always| Folder {
            path: fs::canonicalize(path).unwrap(),
            always,
        };
        request.device = Some(OnDevice {
            access: Access {
                commands: Allow::Ask,
                web: Allow::Always,
                folders: vec![folder(videos.path(), true), folder(sounds.path(), false)],
            },
            home: home.clone(),
            scripts: Some(workspace.path().join("projects").join("abc").join("scripts")),
            secrets: vec![("BOOKS_TOKEN".into(), Secret::new("s3cret"))],
        });
        for yes in [true, false] {
            let stop = Stop::default();
            let mut events = Vec::new();
            let answer = installed
                .claude
                .ask(&request, &stop, &mut |event| {
                    if let Event::Permission { id, .. } = &event {
                        stop.answer(id, if yes { Reply::Yes } else { Reply::No });
                    }
                    events.push(event);
                })
                .unwrap();
            assert_eq!(answer.text, "Hello!");
            assert!(events.contains(&Event::Permission {
                id: "req-1".into(),
                tool: "Bash".into(),
                input: json!({"command": "ls"}),
                description: Some("List the files".into()),
            }));
            let reply: Value = serde_json::from_str(&installed.saved("reply")).unwrap();
            assert_eq!(reply["type"], "control_response");
            assert_eq!(reply["response"]["request_id"], "req-1");
            let response = &reply["response"]["response"];
            if yes {
                assert_eq!(
                    *response,
                    json!({"behavior": "allow", "updatedInput": {"command": "ls"}})
                );
            } else {
                assert_eq!(response["behavior"], "deny");
            }
        }

        // Its own folder, made for it, and only the tools it was given.
        let home = fs::canonicalize(&home).unwrap();
        assert_eq!(fs::canonicalize(installed.saved("folder").trim()).unwrap(), home);
        let arguments = installed.arguments();
        assert_eq!(
            after(&arguments, "--tools"),
            "Read,Write,Edit,Glob,Grep,Bash,WebFetch,WebSearch"
        );
        assert_eq!(after(&arguments, "--permission-mode"), "default");
        assert_eq!(after(&arguments, "--permission-prompt-tool"), "stdio");
        let scripts = fs::canonicalize(workspace.path().join("projects/abc/scripts")).unwrap();
        for given in [videos.path(), sounds.path(), scripts.as_path()] {
            let given = fs::canonicalize(given).unwrap();
            assert!(arguments.contains(&format!("--add-dir={}", given.display())));
        }
        // Without asking: changing files in its own folder and the one
        // allowed always, the web, and the workspace's tools.
        let at = arguments.iter().position(|a| a == "--allowedTools").unwrap();
        let rules: Vec<&str> = arguments[at + 1..]
            .iter()
            .take_while(|a| !a.starts_with("--"))
            .map(String::as_str)
            .collect();
        let videos = fs::canonicalize(videos.path()).unwrap();
        assert_eq!(
            rules,
            [
                changing_files_in(&home).as_str(),
                changing_files_in(&scripts).as_str(),
                "WebFetch",
                "WebSearch",
                changing_files_in(&videos).as_str(),
                "mcp__sawmill",
            ]
        );
    }

    #[test]
    fn its_secrets_reach_its_commands_only_when_it_may_use_them() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let mut request = request(workspace.path(), Conversation::New);
        for (commands, seen) in [
            (Allow::Ask, "s3cret"),
            (Allow::Always, "s3cret"),
            (Allow::Off, "unset"),
        ] {
            request.device = Some(OnDevice {
                access: Access {
                    commands,
                    ..Access::default()
                },
                home: workspace.path().join("work"),
                scripts: None,
                secrets: vec![("BOOKS_TOKEN".into(), Secret::new("s3cret"))],
            });
            // The stand-in asks for a command: answer it.
            let stop = Stop::default();
            installed
                .claude
                .ask(&request, &stop, &mut |event| {
                    if let Event::Permission { id, .. } = &event {
                        stop.answer(id, Reply::No);
                    }
                })
                .unwrap();
            assert_eq!(installed.saved("secret"), seen, "{commands:?}");
            // Never in its arguments.
            assert!(!installed.arguments().iter().any(|a| a.contains("s3cret")));
        }
    }

    #[test]
    fn a_rule_for_a_folder_names_it_whole() {
        assert_eq!(
            changing_files_in(Path::new("/Users/ada/Raw footage")),
            "Edit(//Users/ada/Raw footage/**)"
        );
    }

    #[test]
    fn a_run_is_kept_when_asked() {
        let installed = install();
        let workspace = tempfile::tempdir().unwrap();
        let record = workspace.path().join("kept").join("run.jsonl");
        let mut request = request(workspace.path(), Conversation::New);
        request.record = Some(record.clone());
        installed.ask(&request);
        let kept = fs::read_to_string(record).unwrap();
        assert_eq!(kept.lines().count(), 3);
        assert!(
            kept.lines()
                .all(|line| serde_json::from_str::<Value>(line).is_ok())
        );
    }
}
