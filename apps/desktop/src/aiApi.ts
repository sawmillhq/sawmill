// The connected AI (src-tauri/src/ai.rs): connecting it on this device, and asking it about a workspace.
import { Channel, invoke } from "@tauri-apps/api/core";
import type { DeviceAccess } from "./projectApi.ts";
import type { Call } from "./api.ts";

/** Whether an AI provider can work on this device right now. */
export type AiStatus =
  /** It isn't on this device. */
  | { state: "missing" }
  /** It's here, but not signed in. */
  | { state: "signedOut"; version: string }
  /** `account` is whose account it uses; `plan` is "Claude Pro", when there is one. */
  | { state: "ready"; version: string; account: string | null; plan: string | null }
  /** It's here, but something is wrong with it. */
  | { state: "broken"; problem: string };

/** An AI the app can work with (src-tauri/src/ai.rs): Claude, for now. */
export interface AiProvider {
  id: string;
  name: string;
  /** One sentence: what it is and whose account it uses. */
  description: string;
  /** Where to get it when it isn't on this device. */
  getUrl: string;
  status: AiStatus;
  /** The person said the app may use it, on this device. */
  connected: boolean;
  /** Every model it offers. */
  models: AiChoosable[];
  /** Every effort it offers, least first; none when there's none to choose. */
  efforts: AiChoosable[];
  /** The models it uses on this device, for each kind of work. */
  chosen: AiModels;
}

/** A model or an effort a provider offers: `id` is the name the provider takes for it ("claude-opus-5-5"). */
export interface AiChoosable {
  id: string;
  /** After the provider's name for a model: "Opus 5.5". */
  name: string;
  /** A model that can answer faster, for more of the person's usage. */
  fast: boolean;
}

/** A model and how hard it thinks, by id, and whether it answers fast (only a model that can). */
export interface AiChoice {
  model: string;
  effort: string;
  fast: boolean;
}

/** What each kind of work is asked with (src-tauri/src/ai/models.rs). */
export interface AiModels {
  /** Chats with Sawyer and the agents, and the agents' runs. */
  chat: AiChoice;
  /** The writing commands on selected text. */
  writing: AiChoice;
  /** Naming chats, describing agents. */
  small: AiChoice;
  /** The models starred, offered first. */
  favorites: string[];
}

/** What happens while the AI answers: the next piece of text, or a workspace tool it started using. */
type AiEvent = { type: "text"; text: string } | { type: "tool"; name: string };

export const aiApi = {
  providers: () => invoke<AiProvider[]>("ai_providers"),
  /** Let the app use a provider that's ready. */
  connect: (id: string) => invoke<AiProvider>("ai_connect", { id }),
  /** Stop the app from using it. The provider's own sign-in stays. */
  disconnect: (id: string) => invoke<AiProvider>("ai_disconnect", { id }),
  /** Choose the models it uses on this device; returns it as kept. */
  setModels: (id: string, models: AiModels) => invoke<AiProvider>("ai_set_models", { id, models }),
  /** Star models as favorites; returns them as kept. */
  setFavorites: (id: string, favorites: string[]) => invoke<string[]>("ai_set_favorites", { id, favorites }),
  /** Opens the provider's sign-in in the browser; resolves when that's done or cancelled. */
  signIn: (id: string) => invoke<AiProvider>("ai_sign_in", { id }),
  signInCancel: () => invoke<void>("ai_sign_in_cancel"),
  /** Stop the answer being written here or for a writing command. A chat's has `chat.stop`. */
  stop: () => invoke<void>("ai_stop"),
  /** What Sawyer may use on this device, besides the pages. */
  sawyerDevice: () => invoke<DeviceAccess>("sawyer_device"),
  /** Set what Sawyer may use on this device; returns it as kept. */
  setSawyerDevice: (access: DeviceAccess) => invoke<DeviceAccess>("sawyer_set_device", { access }),
};

/** The connected AI, asked about this workspace. */
export function askApi(call: Call) {
  return {
    /**
     * Ask the connected AI about the workspace. `onEvent` gets the answer
     * as it's written; the whole answer (Markdown) comes back at the end.
     */
    ask: (prompt: string, onEvent: (event: AiEvent) => void) => {
      const channel = new Channel<AiEvent>();
      channel.onmessage = onEvent;
      return call<{ text: string }>("ai_ask", { prompt, onEvent: channel }).then((answer) => answer.text);
    },
    /**
     * Have the connected AI rewrite `text`, a piece of a page as Markdown, as
     * `instruction` says: a writing command on selected text
     * (src-tauri/src/ai/writing.rs). `onText` gets what's written so far; all
     * of it comes back at the end. It only answers: it can't reach the workspace.
     */
    write: (instruction: string, text: string, onText: (soFar: string) => void) => {
      const channel = new Channel<string>();
      let soFar = "";
      channel.onmessage = (piece) => onText((soFar += piece));
      return call<string>("ai_write", { instruction, text, onText: channel });
    },
  };
}
