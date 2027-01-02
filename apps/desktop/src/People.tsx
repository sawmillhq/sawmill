// The people of a workspace (people.rs): a person's or an agent's avatar,
// the profile of the person on this device (Settings › Account), which is
// the same in every workspace on it, and who is in the workspace
// (Settings › Workspace).
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ImageUp } from "lucide-react";
import { type PersonInfo, type WorkspaceInfo, api, errorText, failed, workspaceApi } from "./api.ts";
import { OPTION_COLORS } from "./databases.ts";
import { ask } from "./Dialogs.tsx";
import { ProjectIcon } from "./IconPicker.tsx";
import { fileUrl } from "./pageAssets.ts";
import { squarePicture } from "./picture.ts";
import { Row } from "./SettingsRow.tsx";

/** The colours a profile can have: the eight bright page colours (`default_color` in person.rs picks one). */
const PROFILE_COLORS = OPTION_COLORS.slice(2);

/** Goes up with each new picture, so the window doesn't show the one it loaded before from the same path. */
let pictureVersion = 0;

/** A person's picture, or their initial on their colour; an agent's icon. `size` pixels square. */
export function PersonAvatar({ person, workspace, size }: { person: PersonInfo; workspace: string; size: number }) {
  const style = { width: size, height: size };
  if (person.isAgent)
    return (
      <span className="person-avatar agent" style={style} aria-hidden>
        <ProjectIcon icon={person.agentIcon} project={person.id} workspace={workspace} size={Math.round(size * 0.6)} />
      </span>
    );
  if (person.picture)
    return (
      <img
        className="person-avatar"
        src={`${fileUrl(workspace, person.picture)}&v=${pictureVersion}`}
        style={style}
        alt=""
        draggable={false}
      />
    );
  const initial = [...person.name.trim()][0]?.toUpperCase() ?? "?";
  return (
    <span className={`person-avatar color-${person.color ?? "gray"}`} style={{ ...style, fontSize: size * 0.45 }} aria-hidden>
      {initial}
    </span>
  );
}

/** The people of the workspace in folder `workspace`, null while they're read, and a way to read them again. */
function usePeople(workspace: string): [PersonInfo[] | null, () => Promise<void>, string | null] {
  const [people, setPeople] = useState<PersonInfo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      workspaceApi(workspace)
        .people()
        .then(setPeople, (e) => setProblem(failed("read the workspace's people", e))),
    [workspace],
  );
  useEffect(() => void reload(), [reload]);
  return [people, reload, problem];
}

/** Settings › Workspace: who edits it, people first, then agents. */
export function PeopleList({ workspace }: { workspace: string }) {
  const [people, , problem] = usePeople(workspace);
  if (problem) return <p className="error small">{problem}</p>;
  if (!people?.length) return null;
  return (
    <ul className="people-list" aria-label="People">
      {people.map((person) => (
        <li key={person.id} className="people-row">
          <PersonAvatar person={person} workspace={workspace} size={28} />
          <span className="people-name">{person.name}</span>
          {person.you && <span className="muted small">You</span>}
          {person.isAgent && <span className="muted small">Agent</span>}
          {person.email && <span className="muted small people-email">{person.email}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Settings › Account: the profile of the person on this device, as the
 * workspace of the open page has it. Every change goes to every workspace
 * on the device.
 */
export function ProfileSettings({
  workspace,
  onWorkspaceChange,
}: {
  workspace: WorkspaceInfo;
  onWorkspaceChange: (w: WorkspaceInfo) => void;
}) {
  const [people, reload] = usePeople(workspace.path);
  const [problem, setProblem] = useState<string | null>(null);
  const me = people?.find((p) => p.you) ?? null;
  const others = people?.filter((p) => !p.you && !p.isAgent) ?? [];

  /** Make a change, then read the profile and the workspace again; what went wrong shows under the rows. */
  const change = async (what: string, run: () => Promise<void>) => {
    try {
      setProblem(null);
      await run();
    } catch (e) {
      setProblem(failed(what, e));
    }
    await reload();
    onWorkspaceChange(await workspaceApi(workspace.path).workspaceInfo());
  };

  return (
    <>
      <ProfileName name={workspace.person ?? ""} onSave={(name) => change("change your name", () => api.setProfile({ name }))} />
      {me && (
        <>
          <Row label="Picture" hint="Kept small, in each of your workspaces.">
            <PersonAvatar person={me} workspace={workspace.path} size={36} />
            <PictureButton
              onPicture={(jpeg) =>
                change("change your picture", async () => {
                  await api.setProfilePicture(jpeg);
                  pictureVersion++;
                })
              }
              onProblem={setProblem}
            />
            {me.picture && (
              <button
                className="button"
                onClick={() =>
                  void change("remove your picture", async () => {
                    await api.setProfilePicture(null);
                    pictureVersion++;
                  })
                }
              >
                Remove
              </button>
            )}
          </Row>
          <Row label="Colour" hint="Shown with your initial when you have no picture.">
            <div className="profile-colors" role="radiogroup" aria-label="Colour">
              {PROFILE_COLORS.map(({ color, label }) => (
                <button
                  key={color}
                  role="radio"
                  aria-checked={me.color === color}
                  aria-label={label}
                  title={label}
                  className={`profile-color color-${color}` + (me.color === color ? " selected" : "")}
                  onClick={() => void change("change your colour", () => api.setProfile({ color }))}
                />
              ))}
            </div>
          </Row>
          <ProfileEmail email={me.email ?? ""} onSave={(email) => change("change your email", () => api.setProfile({ email }))} />
        </>
      )}
      {others.length > 0 && <JoinPerson others={others} onJoin={(id) => change("say who you are", () => workspaceApi(workspace.path).joinPerson(id))} />}
      {problem && <p className="error small">{problem}</p>}
    </>
  );
}

/** A text setting saved when the field is left (or on Enter): the name, or the email. */
function SavedField({
  value,
  label,
  placeholder,
  maxLength,
  onSave,
}: {
  value: string;
  label: string;
  placeholder: string;
  maxLength: number;
  onSave: (value: string) => Promise<void>;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="input settings-input"
      value={text}
      placeholder={placeholder}
      aria-label={label}
      maxLength={maxLength}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text.trim() === value) setText(value);
        else void onSave(text.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

function ProfileName({ name, onSave }: { name: string; onSave: (name: string) => Promise<void> }) {
  return (
    <Row
      label="Your name"
      hint="Shown with your edits, in every workspace on this device. Filled in from GitHub or Git; clear it to use that again."
    >
      <SavedField value={name} label="Your name" placeholder="Not set" maxLength={60} onSave={onSave} />
    </Row>
  );
}

function ProfileEmail({ email, onSave }: { email: string; onSave: (email: string) => Promise<void> }) {
  return (
    <Row label="Email" hint="Optional. Everyone in your workspaces can see it.">
      <SavedField value={email} label="Email" placeholder="None" maxLength={200} onSave={onSave} />
    </Row>
  );
}

/** "Choose…": a picture from the device, made small before it's sent. */
function PictureButton({ onPicture, onProblem }: { onPicture: (jpeg: Blob) => Promise<void>; onProblem: (problem: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onPicture(await squarePicture(file));
    } catch (e) {
      onProblem(e instanceof Error ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button className="button" disabled={busy} onClick={() => input.current?.click()}>
        <ImageUp size={14} aria-hidden /> Choose…
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Saying this device is someone already in the workspace: who they are on another device. */
function JoinPerson({ others, onJoin }: { others: PersonInfo[]; onJoin: (id: string) => Promise<void> }) {
  const choose = async (id: string) => {
    const person = others.find((p) => p.id === id);
    if (!person) return;
    const yes = await ask(
      `Your edits on this device will be by ${person.name}, in every workspace on it, with their name, colour and picture. Your favorites here go with you.`,
      { title: `Are you ${person.name}?`, okLabel: `I’m ${person.name}` },
    );
    if (yes) await onJoin(id);
  };
  return (
    <Row label="On another device?" hint="If you’re already in this workspace from another device, choose yourself, so you’re one person everywhere.">
      <span className="select-picker">
        <select className="input" value="" aria-label="Who you are" onChange={(e) => void choose(e.target.value)}>
          <option value="" disabled>
            I’m…
          </option>
          {others.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <ChevronDown size={14} aria-hidden />
      </span>
    </Row>
  );
}
