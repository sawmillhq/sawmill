//! Which model a provider answers with, and how hard it thinks (its
//! effort), for each kind of work: chats and agents, the writing commands,
//! and small tasks such as naming a chat. Each starts as the provider
//! suggests ([`Offer`]); the person changes them in Settings › AI, per
//! provider and per device (`settings.json`), and stars the models the chat
//! offers first, its favorites. A chat keeps the model and effort it was
//! last asked with.
//!
//! A model goes by the name its provider takes for it: Claude Code takes a
//! model's full name ("claude-opus-5-5").

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Provider;
use crate::workspaces::AppSettings;

/// A model, or an effort, a provider offers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Choosable {
    /// The name the provider takes for it, and the one kept in settings.
    pub id: &'static str,
    /// As the window shows it, after the provider's name for a model
    /// ("Opus 5.5").
    pub name: &'static str,
    /// A model that can answer faster, for more of the person's usage.
    pub fast: bool,
}

/// What a provider offers to choose from, and what each kind of work and
/// the favorites start as.
pub struct Offer {
    pub models: &'static [Choosable],
    /// The efforts it takes, least first; none: it has no effort to choose.
    pub efforts: &'static [Choosable],
    /// Model and effort, by id.
    pub chat: (&'static str, &'static str),
    pub writing: (&'static str, &'static str),
    pub small: (&'static str, &'static str),
    pub favorites: &'static [&'static str],
}

impl Offer {
    /// Nothing to choose: the provider decides everything.
    pub const NONE: Offer = Offer {
        models: &[],
        efforts: &[],
        chat: ("", ""),
        writing: ("", ""),
        small: ("", ""),
        favorites: &[],
    };
}

/// The kinds of work, each with a model and effort of its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Task {
    /// Chats with Sawyer and the agents, and the agents' runs.
    Chat,
    /// The writing commands on selected text.
    Writing,
    /// Naming a chat, writing an agent's line.
    Small,
}

/// A model and an effort, by id, and whether it answers fast.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub model: String,
    pub effort: String,
    /// Only with a model that can ([`Choosable::fast`]).
    #[serde(default)]
    pub fast: bool,
}

/// What the person chose for one provider, as kept in `settings.json`.
/// What's missing is what the provider suggests.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chosen {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    chat: Option<Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    writing: Option<Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    small: Option<Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    favorites: Option<Vec<String>>,
}

/// Every provider's, by its id.
pub type ChosenModels = BTreeMap<String, Chosen>;

/// The models in use for a provider. Each is one it offers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Models {
    pub chat: Choice,
    pub writing: Choice,
    pub small: Choice,
    /// The models offered first, in the order they're offered.
    pub favorites: Vec<String>,
}

impl Models {
    pub fn for_task(&self, task: Task) -> &Choice {
        match task {
            Task::Chat => &self.chat,
            Task::Writing => &self.writing,
            Task::Small => &self.small,
        }
    }
}

/// What a [`super::Request`] is asked with: none when the provider has
/// nothing to choose.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Asked {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub fast: bool,
}

impl Asked {
    pub fn with(choice: &Choice) -> Self {
        let named = |id: &str| (!id.is_empty()).then(|| id.to_string());
        Asked {
            model: named(&choice.model),
            effort: named(&choice.effort),
            fast: choice.fast,
        }
    }
}

/// Every model `provider` offers.
pub fn models(provider: &dyn Provider) -> Vec<Choosable> {
    provider.models().models.to_vec()
}

/// Every effort `provider` offers, least first.
pub fn efforts(provider: &dyn Provider) -> Vec<Choosable> {
    provider.models().efforts.to_vec()
}

/// `id`, if it's among `offered`.
fn known(offered: &[Choosable], id: &str) -> Option<String> {
    offered.iter().any(|o| o.id == id).then(|| id.to_string())
}

/// `id`, if `provider` offers a model by that name.
pub fn known_model(provider: &dyn Provider, id: &str) -> Option<String> {
    known(provider.models().models, id)
}

/// Whether `provider`'s model `id` can answer fast.
pub fn can_be_fast(provider: &dyn Provider, id: &str) -> bool {
    provider.models().models.iter().any(|m| m.id == id && m.fast)
}

/// `id`, if `provider` offers an effort by that name.
pub fn known_effort(provider: &dyn Provider, id: &str) -> Option<String> {
    known(provider.models().efforts, id)
}

/// The models `provider` uses on this device.
pub fn in_use(settings: &AppSettings, provider: &dyn Provider) -> Models {
    let offer = provider.models();
    let chosen = settings
        .ai_models
        .get(provider.about().id)
        .cloned()
        .unwrap_or_default();
    let pick = |chosen: Option<Choice>, (model, effort): (&str, &str)| {
        let model = chosen
            .as_ref()
            .and_then(|c| known_model(provider, &c.model))
            .unwrap_or_else(|| model.to_string());
        Choice {
            effort: chosen
                .as_ref()
                .and_then(|c| known_effort(provider, &c.effort))
                .unwrap_or_else(|| effort.to_string()),
            fast: chosen.is_some_and(|c| c.fast) && can_be_fast(provider, &model),
            model,
        }
    };
    Models {
        chat: pick(chosen.chat, offer.chat),
        writing: pick(chosen.writing, offer.writing),
        small: pick(chosen.small, offer.small),
        favorites: match chosen.favorites {
            Some(favorites) => favorites
                .iter()
                .filter_map(|id| known_model(provider, id))
                .collect(),
            None => offer.favorites.iter().map(|id| id.to_string()).collect(),
        },
    }
}

/// What `task` is asked with on this device.
pub fn for_task(settings: &AppSettings, provider: &dyn Provider, task: Task) -> Asked {
    Asked::with(in_use(settings, provider).for_task(task))
}

/// Keep `models` as what's chosen for `provider`. Every model and effort
/// must be one it offers; a favorite named twice counts once.
pub fn choose(settings: &mut AppSettings, provider: &dyn Provider, models: Models) -> Result<(), String> {
    let name = provider.about().name;
    let model = |id: &str| known_model(provider, id).ok_or_else(|| format!("{name} has no model “{id}”."));
    let effort = |id: &str| known_effort(provider, id).ok_or_else(|| format!("{name} has no effort “{id}”."));
    // Fast only goes with a model that can be.
    let choice = |c: &Choice| -> Result<Choice, String> {
        Ok(Choice {
            model: model(&c.model)?,
            effort: effort(&c.effort)?,
            fast: c.fast && can_be_fast(provider, &c.model),
        })
    };
    let mut favorites: Vec<String> = Vec::new();
    for id in &models.favorites {
        let id = model(id)?;
        if !favorites.contains(&id) {
            favorites.push(id);
        }
    }
    let chosen = Chosen {
        chat: Some(choice(&models.chat)?),
        writing: Some(choice(&models.writing)?),
        small: Some(choice(&models.small)?),
        favorites: Some(favorites),
    };
    settings.ai_models.insert(provider.about().id.to_string(), chosen);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::claude_code::CLAUDE;

    const OPUS: &str = "claude-opus-5-5";
    const SONNET: &str = "claude-sonnet-5-5";
    const HAIKU: &str = "claude-haiku-5-5";

    fn choice(model: &str, effort: &str) -> Choice {
        Choice {
            model: model.into(),
            effort: effort.into(),
            fast: false,
        }
    }

    fn models(chat: Choice, writing: Choice, small: Choice, favorites: &[&str]) -> Models {
        Models {
            chat,
            writing,
            small,
            favorites: favorites.iter().map(|id| id.to_string()).collect(),
        }
    }

    #[test]
    fn a_provider_just_connected_has_a_model_and_effort_for_everything() {
        let settings = AppSettings::default();
        let in_use = in_use(&settings, &CLAUDE);
        for task in [Task::Chat, Task::Writing, Task::Small] {
            let asked = for_task(&settings, &CLAUDE, task);
            assert!(asked.model.is_some() && asked.effort.is_some(), "{task:?}");
        }
        assert_eq!(in_use.small.model, HAIKU);
        assert!(!in_use.favorites.is_empty());
    }

    #[test]
    fn a_choice_is_kept_and_used() {
        let mut settings = AppSettings::default();
        choose(
            &mut settings,
            &CLAUDE,
            models(
                choice(OPUS, "high"),
                choice(SONNET, "low"),
                choice(HAIKU, "low"),
                &[OPUS, SONNET, OPUS],
            ),
        )
        .unwrap();
        assert_eq!(in_use(&settings, &CLAUDE).favorites, [OPUS, SONNET]);
        assert_eq!(
            for_task(&settings, &CLAUDE, Task::Chat),
            Asked {
                model: Some(OPUS.into()),
                effort: Some("high".into()),
                fast: false,
            }
        );
        // Kept as the settings file has it.
        let saved = serde_json::to_value(&settings.ai_models).unwrap();
        assert_eq!(saved["claude"]["chat"]["effort"], "high");
    }

    #[test]
    fn only_a_model_that_can_be_fast_is() {
        let mut settings = AppSettings::default();
        let fast = |model: &str| Choice {
            fast: true,
            ..choice(model, "low")
        };
        choose(
            &mut settings,
            &CLAUDE,
            models(fast(OPUS), fast(HAIKU), fast("claude-opus-5-6"), &[]),
        )
        .unwrap();
        assert!(for_task(&settings, &CLAUDE, Task::Chat).fast);
        assert!(!for_task(&settings, &CLAUDE, Task::Writing).fast);
        assert!(!for_task(&settings, &CLAUDE, Task::Small).fast);
    }

    #[test]
    fn a_model_or_effort_the_provider_doesnt_offer_is_refused() {
        let mut settings = AppSettings::default();
        let fine = choice(HAIKU, "low");
        for wrong in [choice("--danger", "low"), choice(OPUS, "--danger")] {
            let refused = choose(
                &mut settings,
                &CLAUDE,
                models(wrong, fine.clone(), fine.clone(), &[]),
            );
            assert!(refused.is_err());
        }
        assert!(settings.ai_models.is_empty());
    }

    #[test]
    fn a_choice_kept_that_isnt_offered_any_more_is_the_suggested_one_again() {
        let mut settings = AppSettings::default();
        settings.ai_models.insert(
            "claude".into(),
            serde_json::from_value(serde_json::json!({
                "chat": { "model": "gone", "effort": "high" },
                "favorites": ["gone", OPUS]
            }))
            .unwrap(),
        );
        let models = in_use(&settings, &CLAUDE);
        assert_eq!(models.chat, choice(CLAUDE.models().chat.0, "high"));
        assert_eq!(models.favorites, [OPUS]);
    }
}
