// A project's secrets on its page (ProjectPage.tsx): the keys, tokens and
// passwords its scripts need, which its agent asks for itself (its
// add_secret tool) or the person adds here, and whether each is set on this
// device. The value is typed here in plain sight, as it's pasted, and goes
// to this device's keychain (src-tauri/src/projects/secrets.rs); it never
// comes back to the window, and never syncs: each device has its own.
import { useCallback, useEffect, useState } from "react";
import { type ProjectSecret, failed } from "./api.ts";
import { ask } from "./Dialogs.tsx";
import { Row } from "./SettingsRow.tsx";
import { useWorkspace } from "./workspace.ts";

export function SecretSettings({
  project,
  name,
  diskVersion,
  onError,
}: {
  project: string;
  /** The project's name, for the words. */
  name: string;
  /** Goes up when files change on disk: its agent may have asked for one. */
  diskVersion: number;
  onError: (message: string) => void;
}) {
  const projects = useWorkspace().projects;
  const [secrets, setSecrets] = useState<ProjectSecret[] | null>(null);
  const reread = useCallback(
    () => projects.secrets(project).then(setSecrets, (e) => onError(failed(`read ${name}'s secrets`, e))),
    [projects, project, name, onError],
  );
  useEffect(() => void reread(), [reread, diskVersion]);
  if (!secrets) return null;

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
  const add = (env: string, what: string, value: string) =>
    run("add the secret", async () => {
      await projects.addSecret(project, env, what);
      if (value.trim()) await projects.setSecret(project, env, value);
    });
  const remove = async (secret: ProjectSecret) => {
    const sure = await ask(`${name}'s scripts won't get it any more, on any device. It's taken out of this device's keychain too.`, {
      title: `Delete “${secret.name || secret.env}”?`,
      okLabel: "Delete",
      danger: true,
    });
    if (sure) await run("delete the secret", () => projects.removeSecret(project, secret.env));
  };

  return (
    <>
      {secrets.length === 0 ? (
        <p className="project-page-about muted">None yet. {name} asks for one when its scripts need a key or a password, or add one yourself.</p>
      ) : (
        <div className="device-settings">
          {secrets.map((secret) => (
            <SecretRow
              key={secret.env}
              secret={secret}
              onSet={(value) => run("save it", () => projects.setSecret(project, secret.env, value))}
              onRemove={() => void remove(secret)}
            />
          ))}
        </div>
      )}
      <AddSecret taken={secrets.map((s) => s.env)} onAdd={add} />
    </>
  );
}

/** A field for a secret's value: shown as it's typed or pasted, and never again. */
function ValueInput({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  return (
    <input
      className="input secret-value"
      aria-label={label}
      placeholder="Paste it here"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function SecretRow({
  secret,
  onSet,
  onRemove,
}: {
  secret: ProjectSecret;
  onSet: (value: string) => Promise<boolean>;
  onRemove: () => void;
}) {
  const [replacing, setReplacing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const label = secret.name || secret.env;
  const stop = () => {
    setValue("");
    setReplacing(false);
  };
  const save = async () => {
    if (!value.trim()) return;
    setBusy(true);
    const saved = await onSet(value);
    setBusy(false);
    if (saved) stop();
  };
  const hint = (
    <>
      <code>{secret.env}</code> · {secret.set ? "Set on this device" : "Not set on this device"}
    </>
  );
  return (
    <Row label={label} hint={hint}>
      <div className="row secret-controls">
        {secret.set && !replacing ? (
          <button className="button small" onClick={() => setReplacing(true)}>
            Replace…
          </button>
        ) : (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && replacing) stop();
            }}
          >
            <ValueInput label={label} value={value} onChange={setValue} autoFocus={replacing} />
            <button className="button small primary" type="submit" disabled={busy || !value.trim()}>
              Save
            </button>
            {replacing && (
              <button className="button small" type="button" onClick={stop}>
                Cancel
              </button>
            )}
          </form>
        )}
        {!replacing && (
          <button className="button small" aria-label={`Delete ${label}`} onClick={onRemove}>
            Delete
          </button>
        )}
      </div>
    </Row>
  );
}

/** The variable a secret called `name` would get: "Moneybird API token" → MONEYBIRD_API_TOKEN. */
export function variableFor(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^[_0-9]+|_+$/g, "")
    .slice(0, 64);
}

/** Add a secret by hand: what it is, its variable, and its value if it's at hand. */
function AddSecret({
  taken,
  onAdd,
}: {
  taken: string[];
  onAdd: (env: string, name: string, value: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  /** Null until it's typed: then it follows the name. */
  const [typedEnv, setTypedEnv] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const env = typedEnv ?? variableFor(name);
  const close = () => {
    setOpen(false);
    setName("");
    setTypedEnv(null);
    setValue("");
  };
  if (!open)
    return (
      <p>
        <button className="button small" onClick={() => setOpen(true)}>
          Add a secret…
        </button>
      </p>
    );
  const exists = taken.includes(env);
  const submit = async () => {
    setBusy(true);
    const added = await onAdd(env, name, value);
    setBusy(false);
    if (added) close();
  };
  return (
    <form
      className="secret-add"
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
          className="input secret-value"
          placeholder="MONEYBIRD_API_TOKEN"
          autoCapitalize="characters"
          spellCheck={false}
          value={env}
          onChange={(e) => setTypedEnv(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
        />
      </label>
      <label>
        The key or password (or fill it in later)
        <ValueInput label="The key or password" value={value} onChange={setValue} />
      </label>
      {exists && <p className="muted">There's a secret {env} already.</p>}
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
