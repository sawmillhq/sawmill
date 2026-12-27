// The menus on the step that shows of a task (TaskTop.tsx): who does
// it, a person or an agent and one of its skills, and "…" with what else
// can be done with the step (`stepActions` in taskSteps.ts).
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Ellipsis, MessageSquarePlus, Minus, Pencil, RotateCcw, Trash2, UserRound, Zap } from "lucide-react";
import { whoName } from "./activity.ts";
import { WhoIcon } from "./Activity.tsx";
import type { AgentSummary, PageSummary, StepWho as Who, TaskStep } from "./api.ts";
import { skillsOf } from "./pageMoves.ts";
import { Popover } from "./Popover.tsx";
import type { stepActions } from "./taskSteps.ts";

/** Who does `step`, as a button that changes it: "You", or an agent, with one of its skills for "Start" to start. */
export function StepWho({ step, agents, pages, onAssign }: { step: TaskStep; agents: AgentSummary[]; pages: PageSummary[]; onAssign: (who: Who) => void }) {
  const name = step.agent ? whoName(agents, step) : "You";
  return (
    <Popover
      label="Who does this step"
      trigger={(toggle, expanded) => (
        <button className="task-step-who muted" title="Who does this step" aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
          {name}
        </button>
      )}
    >
      {(close) => {
        const choice = (who: Who, icon: ReactNode, label: string, skill = false) => {
          const on = step.agent === who.agent && step.skill === who.skill;
          return (
            <button
              key={`${who.agent}\n${who.skill}`}
              role="menuitemradio"
              aria-checked={on}
              className={"menu-item" + (on ? " selected" : "") + (skill ? " task-step-skill" : "")}
              onClick={() => {
                close();
                if (!on) onAssign(who);
              }}
            >
              <span className="menu-check">{icon}</span>
              <span className="menu-label">{label}</span>
            </button>
          );
        };
        return (
          <>
            {choice({ agent: null, skill: null }, <UserRound size={14} />, "You")}
            {agents.length > 0 && <div className="menu-separator" role="separator" />}
            {agents.flatMap((agent) => [
              choice({ agent: agent.id, skill: null }, <WhoIcon agents={agents} who={{ agent: agent.id }} size={14} />, agent.name || "Untitled"),
              ...skillsOf(pages, agent.id).map((skill) => choice({ agent: agent.id, skill: skill.id }, <Zap size={14} />, skill.title || "Untitled", true)),
            ])}
          </>
        );
      }}
    </Popover>
  );
}

/**
 * "…" on a step. `index`: its place among the steps, for moving it one
 * earlier or later. `editable`: the steps can change, not only a
 * conversation start. `onDeleteChat`: moves the conversation showing to the Trash.
 */
export function StepMenu({
  title,
  can,
  index,
  editable,
  onRename,
  onEdit,
  onNewChat,
  onDeleteChat,
}: {
  title: string;
  can: ReturnType<typeof stepActions>;
  index: number;
  editable: boolean;
  onRename?: () => void;
  onEdit: (change: { kind: "move"; to: number } | { kind: "skip" | "reopen" | "remove" }) => void;
  onNewChat: () => void;
  onDeleteChat?: () => void;
}) {
  return (
    <Popover
      label={`Step “${title}”`}
      trigger={(toggle, expanded) => (
        <button className="icon-button task-step-more" title="More for this step" aria-label={`More for “${title}”`} aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
          <Ellipsis size={15} />
        </button>
      )}
    >
      {(close) => {
        const item = (icon: ReactNode, label: string, run: () => void, danger = false) => (
          <button
            role="menuitem"
            className={"menu-item" + (danger ? " danger" : "")}
            onClick={() => {
              close();
              run();
            }}
          >
            <span className="menu-check">{icon}</span>
            <span className="menu-label">{label}</span>
          </button>
        );
        return (
          <>
            {item(<MessageSquarePlus size={14} />, "New chat on this step", onNewChat)}
            {onDeleteChat && item(<Trash2 size={14} />, "Move this chat to the Trash", onDeleteChat)}
            {editable && onRename && item(<Pencil size={14} />, "Rename", onRename)}
            {editable && can.up && item(<ArrowLeft size={14} />, "Move earlier", () => onEdit({ kind: "move", to: index - 1 }))}
            {editable && can.down && item(<ArrowRight size={14} />, "Move later", () => onEdit({ kind: "move", to: index + 1 }))}
            {editable && can.skip && item(<Minus size={14} />, "Skip", () => onEdit({ kind: "skip" }))}
            {editable && can.reopen && item(<RotateCcw size={14} />, "Open again", () => onEdit({ kind: "reopen" }))}
            {editable && can.remove && (
              <>
                <div className="menu-separator" role="separator" />
                {item(<Trash2 size={14} />, "Remove", () => onEdit({ kind: "remove" }), true)}
              </>
            )}
          </>
        );
      }}
    </Popover>
  );
}
