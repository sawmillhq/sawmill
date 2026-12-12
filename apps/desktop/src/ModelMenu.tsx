// Choosing a model and how hard it thinks (its effort), as T3 Code does: a
// rail with the favorites and each provider, the models to search and pick
// (⌘1–⌘9) and star, the efforts beside them, and below, the speed for a
// model that can be fast. In the chat (ChatPanel.tsx)
// and for each kind of work in Settings › AI (AiModelSettings.tsx).
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { Check, ChevronDown, Search, Star, Zap } from "lucide-react";
import type { AiChoice, AiChoosable } from "./api.ts";
import { Popover } from "./Popover.tsx";
import { ProviderLogo } from "./ProviderLogo.tsx";

/** The provider whose models these are. */
export interface ModelProvider {
  id: string;
  /** "Claude", before a model's own name. */
  name: string;
}

type Tab = "favorites" | "provider";

/** The models a tab lists: matching `query` across all of them, or else the tab's own. */
export function listed(
  models: AiChoosable[],
  favorites: string[],
  tab: Tab,
  query: string,
  provider: string,
) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    return models.filter((m) =>
      words.every((w) => `${provider} ${m.name}`.toLowerCase().includes(w)),
    );
  }
  return tab === "favorites"
    ? models.filter((m) => favorites.includes(m.id))
    : models;
}

/** "Opus 5.5 High": the model, and the effort when there is one to choose. */
export function choiceLabel(
  models: AiChoosable[],
  efforts: AiChoosable[],
  current: AiChoice,
): string {
  const model =
    models.find((m) => m.id === current.model)?.name ?? current.model;
  const effort = efforts.find((e) => e.id === current.effort)?.name;
  return effort ? `${model} ${effort}` : model;
}

/** Whether it answers fast: asked for, with a model that can. */
export function isFast(models: AiChoosable[], current: AiChoice): boolean {
  return current.fast && !!models.find((m) => m.id === current.model)?.fast;
}

export function ModelMenu({
  provider,
  models,
  efforts,
  favorites,
  current,
  onPick,
  onFavorites,
  look,
  label,
}: {
  provider: ModelProvider;
  models: AiChoosable[];
  /** Least first; none when there's no effort to choose. */
  efforts: AiChoosable[];
  favorites: string[];
  current: AiChoice;
  onPick: (part: Partial<AiChoice>) => void;
  onFavorites: (favorites: string[]) => void;
  /** A small chip beside the question, or a field in Settings. */
  look: "chip" | "field";
  /** What it's the model for, for a screen reader. */
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("favorites");
  const [query, setQuery] = useState("");
  const shown = listed(models, favorites, tab, query, provider.name);
  const model = models.find((m) => m.id === current.model);
  const fast = isFast(models, current);
  const named = choiceLabel(models, efforts, current) + (fast ? " Fast" : "");

  const toggle = (next: boolean) => {
    if (next) {
      // On the favorites, unless the model it has isn't one.
      setTab(favorites.includes(current.model) ? "favorites" : "provider");
      setQuery("");
    }
    setOpen(next);
  };

  // In the order they're offered, whatever order they were starred in.
  const star = (id: string) => {
    const on = favorites.includes(id);
    onFavorites(
      models
        .map((m) => m.id)
        .filter((m) => (m === id ? !on : favorites.includes(m))),
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // ⌘1–⌘9: the model with that number.
    const n = Number(e.key);
    if ((e.metaKey || e.ctrlKey) && n >= 1 && n <= 9 && shown[n - 1]) {
      e.preventDefault();
      onPick({ model: shown[n - 1].id });
    }
  };

  return (
    <Popover
      label={label}
      className="model-menu"
      open={open}
      onOpenChange={toggle}
      trigger={(toggleMenu, expanded) => (
        <button
          type="button"
          className={look === "chip" ? "model-chip" : "input model-field"}
          title={
            look === "chip"
              ? "The model it answers with, and how hard it thinks"
              : undefined
          }
          aria-label={`${label}: ${provider.name} ${named}`}
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={toggleMenu}
        >
          <ProviderLogo
            provider={provider.id}
            size={look === "chip" ? 12 : 14}
          />
          <span>{choiceLabel(models, efforts, current)}</span>
          {fast && (
            <Zap
              size={look === "chip" ? 12 : 14}
              className="model-fast"
              aria-hidden
            />
          )}
          <ChevronDown size={look === "chip" ? 12 : 14} aria-hidden />
        </button>
      )}
    >
      {() => (
        <div className="model-menu-panel" onKeyDown={onKeyDown}>
          <div className="model-menu-body">
            <div
              className="model-menu-rail"
              role="tablist"
              aria-label="Which models"
            >
              <RailTab
                selected={tab === "favorites" && !query}
                label="Favorites"
                onPick={() => (setTab("favorites"), setQuery(""))}
              >
                <Star size={16} fill="currentColor" />
              </RailTab>
              <RailTab
                selected={tab === "provider" && !query}
                label={provider.name}
                onPick={() => (setTab("provider"), setQuery(""))}
              >
                <ProviderLogo provider={provider.id} size={18} />
              </RailTab>
            </div>
            <div className="model-menu-models">
              <label className="model-menu-search">
                <Search size={15} aria-hidden />
                <input
                  autoFocus
                  placeholder="Search models…"
                  aria-label="Search models"
                  // No macOS typing suggestions: while one shows, the first
                  // click on a model only closes it (Search.tsx).
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  {...{ writingsuggestions: "false" }}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && shown[0]) {
                      e.preventDefault();
                      onPick({ model: shown[0].id });
                      setOpen(false);
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      e.currentTarget
                        .closest(".model-menu")
                        ?.querySelector<HTMLElement>(".model-menu-model")
                        ?.focus();
                    }
                  }}
                />
              </label>
              <div className="model-menu-list">
                {shown.map((m, i) => {
                  const starred = favorites.includes(m.id);
                  return (
                    <div key={m.id} className="model-menu-row">
                      <button
                        role="menuitemradio"
                        aria-checked={m.id === current.model}
                        className="menu-item model-menu-model"
                        onClick={() => onPick({ model: m.id })}
                      >
                        <ProviderLogo provider={provider.id} size={16} />
                        <span className="menu-label">
                          {provider.name} {m.name}
                        </span>
                        {m.id === current.model && (
                          <Check
                            size={14}
                            className="model-menu-check"
                            aria-hidden
                          />
                        )}
                        {i < 9 && <kbd>⌘{i + 1}</kbd>}
                      </button>
                      <button
                        type="button"
                        className={
                          "icon-button model-menu-star" +
                          (starred ? " starred" : "")
                        }
                        title={
                          starred
                            ? "Take out of the favorites"
                            : "Add to the favorites"
                        }
                        aria-label={`${starred ? "Take out of" : "Add to"} the favorites: ${provider.name} ${m.name}`}
                        aria-pressed={starred}
                        onClick={() => star(m.id)}
                      >
                        <Star
                          size={13}
                          fill={starred ? "currentColor" : "none"}
                        />
                      </button>
                    </div>
                  );
                })}
                {!shown.length && (
                  <p className="model-menu-empty muted small">
                    {query
                      ? "No models match."
                      : "Star a model to keep it here."}
                  </p>
                )}
              </div>
            </div>
            {efforts.length > 0 && (
              <div
                className="model-menu-efforts"
                role="group"
                aria-label="Reasoning"
              >
                <div className="model-menu-heading">
                  <span>Reasoning</span>
                  <span className="muted">{model?.name}</span>
                </div>
                {efforts.map((e) => (
                  <button
                    key={e.id}
                    role="menuitemradio"
                    aria-checked={e.id === current.effort}
                    className="menu-item model-menu-effort"
                    onClick={() => onPick({ effort: e.id })}
                  >
                    <span className="menu-label">{e.name}</span>
                    {e.id === current.effort && (
                      <Check
                        size={14}
                        className="model-menu-check"
                        aria-hidden
                      />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
          {models.some((m) => m.fast) && (
            <div className="model-menu-footer">
              <div
                className="segmented words"
                role="radiogroup"
                aria-label="Speed"
                title={
                  model?.fast
                    ? undefined
                    : `${provider.name} ${model?.name ?? ""} has no fast mode`
                }
              >
                {[
                  { on: false, name: "Standard" },
                  { on: true, name: "Fast" },
                ].map((speed) => (
                  <button
                    key={speed.name}
                    type="button"
                    role="radio"
                    aria-checked={speed.on === fast}
                    className={
                      "segment" + (speed.on === fast ? " selected" : "")
                    }
                    title={
                      speed.on && model?.fast
                        ? "Answers faster, and uses up more of your plan's usage"
                        : undefined
                    }
                    disabled={!model?.fast}
                    onClick={() => onPick({ fast: speed.on })}
                  >
                    {speed.on && <Zap size={13} aria-hidden />}
                    {speed.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Popover>
  );
}

function RailTab({
  selected,
  label,
  onPick,
  children,
}: {
  selected: boolean;
  label: string;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={"model-menu-tab" + (selected ? " selected" : "")}
      title={label}
      aria-label={label}
      onClick={onPick}
    >
      {children}
    </button>
  );
}
