// Settings › AI, under a connected provider: the model it answers with for
// each kind of work and how hard it thinks (its effort), each chosen as in
// the chat (ModelMenu.tsx), where models are starred as favorites too. Kept
// on this device (src-tauri/src/ai/models.rs).
import { type AiChoice, type AiModels, type AiProvider, aiApi, failed } from "./api.ts";
import { ModelMenu } from "./ModelMenu.tsx";
import { Row } from "./SettingsRow.tsx";

const TASKS: { task: "chat" | "writing" | "small"; label: string; hint: string }[] = [
  {
    task: "chat",
    label: "Chats and agents",
    hint: "What Sawyer and the agents answer with. A chat can switch to another.",
  },
  { task: "writing", label: "Writing", hint: "The writing commands on text you select in a page." },
  {
    task: "small",
    label: "Small tasks",
    hint: "Naming chats and describing projects. A small, fast model is enough.",
  },
];

export function AiModelSettings({
  provider,
  onChange,
  onError,
}: {
  provider: AiProvider;
  onChange: (next: AiProvider) => void;
  onError: (message: string) => void;
}) {
  const { models, efforts, chosen } = provider;

  const change = async (next: AiModels) => {
    onChange({ ...provider, chosen: next });
    try {
      onChange(await aiApi.setModels(provider.id, next));
    } catch (e) {
      onChange(provider);
      onError(failed("change the models", e));
    }
  };

  return (
    <div className="ai-models">
      {TASKS.map(({ task, label, hint }) => (
        <Row key={task} label={label} hint={hint}>
          <ModelMenu
            look="field"
            label={label}
            provider={provider}
            models={models}
            efforts={efforts}
            favorites={chosen.favorites}
            current={chosen[task]}
            onPick={(part: Partial<AiChoice>) => void change({ ...chosen, [task]: { ...chosen[task], ...part } })}
            onFavorites={(favorites) => void change({ ...chosen, favorites })}
          />
        </Row>
      ))}
    </div>
  );
}
