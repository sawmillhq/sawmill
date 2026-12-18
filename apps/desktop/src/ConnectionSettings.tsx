// An agent's connections on its page (AgentPage.tsx): the credentials its
// scripts need, which the agent asks for itself (its add_connection tool)
// or the person adds here, and whether each is connected on this device. The secret is typed here
// once and goes to this device's keychain (src-tauri/src/agents/connections.rs);
// it never comes back to the window, and never syncs: each device connects
// its own.
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { type AgentConnection, failed } from "./api.ts";
import { ask } from "./Dialogs.tsx";
import { Row } from "./SettingsRow.tsx";
import { useWorkspace } from "./workspace.ts";

export function ConnectionSettings({
  agent,
  name,
  diskVersion,
  onError,
}: {
  agent: string;
  /** The agent's name, for the words. */
  name: string;
  /** Goes up when files change on disk: the agent may have asked for one. */
  diskVersion: number;
  onError: (message: string) => void;
}) {
  const agents = useWorkspace().agents;
  const [connections, setConnections] = useState<AgentConnection[] | null>(null);
  const reread = useCallback(
    () => agents.connections(agent).then(setConnections, (e) => onError(failed(`read ${name}'s connections`, e))),
    [agents, agent, name, onError],
  );
  useEffect(() => void reread(), [reread, diskVersion]);
  if (!connections) return null;

  /** Whether it worked. */
  const run = async (what: string, action: () => Promise<void>) => {
    let done = true;
    try {
      await action();
    } catch (e) {
      onError(failed(what, e));
      done = false;
    }
    await reread();
    return done;
  };
  const add = (env: string, what: string, secret: string) =>
    run("add the connection", async () => {
      await agents.addConnection(agent, env, what);
      if (secret.trim()) await agents.connect(agent, env, secret);
    });
  const remove = async (connection: AgentConnection) => {
    const sure = await ask(`${name} won't get it any more, on any device. It's taken out of this device's keychain too.`, {
      title: `Remove “${connection.name || connection.env}”?`,
      okLabel: "Remove",
      danger: true,
    });
    if (sure) await run("remove the connection", () => agents.removeConnection(agent, connection.env));
  };

  return (
    <>
      {connections.length === 0 ? (
        <p className="agent-page-about muted">None yet. {name} asks for one when its scripts need a key or a password, or add one yourself.</p>
      ) : (
        <div className="device-settings">
          {connections.map((connection) => (
            <ConnectionRow
              key={connection.env}
              connection={connection}
              onConnect={async (secret) => void (await run("connect it", () => agents.connect(agent, connection.env, secret)))}
              onDisconnect={async () => void (await run("disconnect it", () => agents.disconnect(agent, connection.env)))}
              onRemove={() => void remove(connection)}
            />
          ))}
        </div>
      )}
      <AddConnection taken={connections.map((c) => c.env)} onAdd={add} />
    </>
  );
}

/** The variable a connection called `name` would get: "Moneybird API token" → MONEYBIRD_API_TOKEN. */
export function variableFor(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^[_0-9]+|_+$/g, "")
    .slice(0, 64);
}

/** Add a connection by hand: what it is, its variable, and the secret if it's at hand. */
function AddConnection({
  taken,
  onAdd,
}: {
  taken: string[];
  onAdd: (env: string, name: string, secret: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  /** Null until it's typed: then it follows the name. */
  const [typedEnv, setTypedEnv] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const env = typedEnv ?? variableFor(name);
  const close = () => {
    setOpen(false);
    setName("");
    setTypedEnv(null);
    setSecret("");
  };
  if (!open)
    return (
      <p>
        <button className="button small" onClick={() => setOpen(true)}>
          Add a connection…
        </button>
      </p>
    );
  const exists = taken.includes(env);
  const submit = async () => {
    setBusy(true);
    const added = await onAdd(env, name, secret);
    setBusy(false);
    if (added) close();
  };
  return (
    <form
      className="connection-add"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <label>
        What it is
        <input className="input" autoFocus placeholder="Moneybird API token" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Variable its scripts read
        <input
          className="input"
          placeholder="MONEYBIRD_API_TOKEN"
          autoCapitalize="characters"
          spellCheck={false}
          value={env}
          onChange={(e) => setTypedEnv(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
        />
      </label>
      <label>
        The key or password
        <input
          className="input"
          type="password"
          placeholder="Paste it here, or connect it later"
          autoComplete="off"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </label>
      {exists && <p className="muted">There's a connection {env} already.</p>}
      <div className="row">
        <button className="button small primary" type="submit" disabled={busy || !name.trim() || !env || exists}>
          Add
        </button>
        <button className="button small" type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ConnectionRow({
  connection,
  onConnect,
  onDisconnect,
  onRemove,
}: {
  connection: AgentConnection;
  onConnect: (secret: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRemove: () => void;
}) {
  const [typing, setTyping] = useState(false);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const label = connection.name || connection.env;
  const connect = async () => {
    if (!secret.trim()) return;
    setBusy(true);
    await onConnect(secret);
    setBusy(false);
    setSecret("");
    setTyping(false);
  };
  const hint = (
    <>
      <code>{connection.env}</code> · {connection.connected ? "Connected on this device" : "Not connected on this device"}
    </>
  );
  return (
    <Row label={label} hint={hint}>
      <div className="row connection-controls">
        {connection.connected && !typing ? (
          <>
            <button className="button small" onClick={() => setTyping(true)}>
              Replace…
            </button>
            <button className="button small" onClick={() => void onDisconnect()}>
              Disconnect
            </button>
          </>
        ) : (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          >
            <input
              className="input"
              type="password"
              aria-label={label}
              placeholder="Paste it here"
              autoComplete="off"
              value={secret}
              autoFocus={typing}
              onChange={(e) => setSecret(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && typing) {
                  setSecret("");
                  setTyping(false);
                }
              }}
            />
            <button className="button small primary" type="submit" disabled={busy || !secret.trim()}>
              Connect
            </button>
            {typing && (
              <button
                className="button small"
                type="button"
                onClick={() => {
                  setSecret("");
                  setTyping(false);
                }}
              >
                Cancel
              </button>
            )}
          </form>
        )}
        <button className="icon-button" title="Remove this connection" aria-label={`Remove ${label}`} onClick={onRemove}>
          <X size={14} />
        </button>
      </div>
    </Row>
  );
}
