//! Images and other attachments in a page's `assets/` folder, the
//! workspace's own (`assets/` beside `pages/`, for its icon) and a project's
//! (`projects/<id>/assets/`, for its icon), and people's pictures
//! (`people/<id>/picture.jpg`): saving the
//! ones pasted, dropped or uploaded, removing a page's ones it no longer
//! links to, saving a copy elsewhere (Download), and
//! the `page-asset:` protocol the window loads them through.

use std::path::{Component, Path, PathBuf};

use percent_encoding::percent_decode_str;
use tauri::http::{Request, Response, StatusCode, header::CONTENT_TYPE};
use tauri::ipc::InvokeBody;
use tauri::{AppHandle, Manager, State, UriSchemeContext, UriSchemeResponder};
use tauri_plugin_dialog::DialogExt;

use crate::commands::{AppState, CmdResult, blocking, text};
use crate::devlog;

/// The protocol's name. The window asks for a file by its path in the
/// workspace, `page-asset://localhost/pages%2F<page-id>%2Fassets%2F<file>?workspace=<folder>`
/// (via `convertFileSrc`), the folder URI-encoded. Only the files
/// [`asset_file`] allows are served.
pub const PROTOCOL: &str = "page-asset";

/// Save a file pasted or dropped into page `page` of the workspace `workspace`
/// (headers) as `name` (header); with a `project` header instead, into that
/// project's `assets/`, and with neither into the workspace's own `assets/`
/// (their icons). Headers are URI-encoded, and the body is the file's
/// bytes. Returns the link to it from the page, the project's folder or the
/// workspace, `assets/<name>`.
#[tauri::command]
pub async fn add_page_asset(
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> CmdResult<String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the file's bytes".into());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
            .ok_or_else(|| format!("Missing the {name} header"))
    };
    let (page, project) = (header("page").ok(), header("project").ok());
    let (name, bytes) = (header("name")?, bytes.clone());
    state
        .change(
            Path::new(&header("workspace")?),
            "add_page_asset",
            move |engine| {
                let (link, to) = match (&page, &project) {
                    (Some(page), _) => (engine.add_page_asset(page, &name, &bytes), format!("page {page}")),
                    (None, Some(project)) => (
                        engine.add_project_asset(project, &name, &bytes),
                        format!("project {project}"),
                    ),
                    (None, None) => (engine.add_workspace_asset(&name, &bytes), "the workspace".into()),
                };
                let link = link.map_err(text)?;
                devlog::info("save", format!("Added {link} ({} bytes) to {to}", bytes.len()));
                Ok(link)
            },
        )
        .await
}

/// Delete the files in page `id`'s `assets/` it no longer links to. The
/// window asks once the page is closed everywhere, when its undo history
/// (which could bring a link back) is gone.
#[tauri::command]
pub async fn remove_unused_page_assets(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<()> {
    // Not `state.change`: its worker is told only when files were removed.
    let (engine, edited) = state.engine(&workspace)?;
    blocking("remove_unused_page_assets", move || {
        let removed = engine.remove_unused_page_assets(&id).map_err(text)?;
        if !removed.is_empty() {
            devlog::info(
                "save",
                format!("Removed {} files page {id} no longer links to", removed.len()),
            );
            edited();
        }
        Ok(())
    })
    .await
}

/// Copy the file at `path` (in the workspace, as the protocol takes it, not
/// URI-encoded) to `dest`, chosen by the person.
#[tauri::command]
pub async fn save_page_asset(
    state: State<'_, AppState>,
    workspace: PathBuf,
    path: String,
    dest: String,
) -> CmdResult<()> {
    let (engine, _) = state.engine(&workspace)?;
    blocking("save_page_asset", move || {
        let file = asset_file(engine.root(), &path).ok_or("The image isn't in this workspace")?;
        std::fs::copy(&file, &dest).map_err(text)?;
        Ok(())
    })
    .await
}

/// Save a file the page made (a diagram as a PNG), the body its bytes,
/// where the person chooses: the dialog is asked for here, so the window
/// can't name a path to write to. `name` (header, URI-encoded) is the name
/// the dialog suggests. Returns whether it was saved (false: cancelled).
#[tauri::command]
pub async fn save_page_download(app: AppHandle, request: tauri::ipc::Request<'_>) -> CmdResult<bool> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the file's bytes".into());
    };
    let name = request
        .headers()
        .get("name")
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_else(|| "Download".into());
    let bytes = bytes.clone();
    blocking("save_page_download", move || {
        let Some(dest) = app.dialog().file().set_file_name(&name).blocking_save_file() else {
            return Ok(false);
        };
        let dest = dest.into_path().map_err(text)?;
        std::fs::write(&dest, &bytes).map_err(text)?;
        Ok(true)
    })
    .await
}

/// Answers `page-asset:` requests with the file from the folders
/// [`asset_file`] allows, and nothing outside them.
pub fn serve(
    ctx: UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app: AppHandle = ctx.app_handle().clone();
    let path = request.uri().path().trim_start_matches('/').to_string();
    let workspace = request
        .uri()
        .query()
        .and_then(|q| q.split('&').find_map(|pair| pair.strip_prefix("workspace=")))
        .map(|w| percent_decode_str(w).decode_utf8_lossy().into_owned());
    tauri::async_runtime::spawn_blocking(move || {
        let response = match workspace.and_then(|w| read(&app, Path::new(&w), &path)) {
            Some(bytes) => Response::builder()
                .header(CONTENT_TYPE, content_type(&path))
                .body(bytes),
            None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
        };
        responder.respond(response.expect("valid response"));
    });
}

fn read(app: &AppHandle, workspace: &Path, path: &str) -> Option<Vec<u8>> {
    let rel = percent_decode_str(path).decode_utf8().ok()?;
    let (engine, _) = app.state::<AppState>().engine(workspace).ok()?;
    std::fs::read(asset_file(engine.root(), &rel)?).ok()
}

/// The file at `rel` in the workspace, if it's in `pages/`, the
/// workspace's own `assets/` or a project's `projects/<id>/assets/`, or is a
/// person's picture, and nothing outside them.
fn asset_file(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    if !rel.components().all(|c| matches!(c, Component::Normal(_))) {
        return None;
    }
    let parts: Vec<_> = rel.iter().collect();
    let folder: PathBuf = match parts.as_slice() {
        [top, ..] if *top == docsync::layout::PAGES_DIR || *top == docsync::layout::WORKSPACE_ASSETS => {
            top.into()
        }
        [top, project, assets, _, ..]
            if *top == docsync::layout::PROJECTS_DIR && *assets == docsync::layout::PAGE_ASSETS =>
        {
            [top, project, assets].iter().collect()
        }
        // A person's picture, and nothing else of theirs.
        [top, _, picture]
            if *top == docsync::layout::PEOPLE_DIR && *picture == docsync::layout::PERSON_PICTURE =>
        {
            top.into()
        }
        _ => return None,
    };
    let folder = root.join(folder).canonicalize().ok()?;
    // Canonical, so a symlink can't lead out of the folder either.
    let file = root.join(rel).canonicalize().ok()?;
    file.starts_with(&folder).then_some(file)
}

fn content_type(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_types_follow_the_extension() {
        assert_eq!(content_type("a%2Fassets%2Fphoto.JPG"), "image/jpeg");
        assert_eq!(content_type("a%2Fassets%2Fnotes"), "application/octet-stream");
    }

    #[test]
    fn asset_files_stay_inside_the_pages_and_assets_folders() {
        let dir = tempfile::tempdir().unwrap();
        let assets = dir.path().join(docsync::layout::PAGES_DIR).join("p1/assets");
        std::fs::create_dir_all(&assets).unwrap();
        std::fs::write(assets.join("photo.png"), b"x").unwrap();
        std::fs::create_dir_all(dir.path().join("assets")).unwrap();
        std::fs::write(dir.path().join("assets/logo.png"), b"x").unwrap();
        std::fs::write(dir.path().join("secret.txt"), b"x").unwrap();
        std::fs::write(dir.path().join("workspace.json"), b"{}").unwrap();
        assert!(asset_file(dir.path(), "pages/p1/assets/photo.png").is_some());
        assert!(asset_file(dir.path(), "assets/logo.png").is_some());
        assert!(asset_file(dir.path(), "pages/p1/assets/missing.png").is_none());
        assert!(asset_file(dir.path(), "p1/assets/photo.png").is_none());
        assert!(asset_file(dir.path(), "workspace.json").is_none());
        assert!(asset_file(dir.path(), "secret.txt").is_none());
        assert!(asset_file(dir.path(), "assets/../secret.txt").is_none());
        assert!(asset_file(dir.path(), "../secret.txt").is_none());
        assert!(asset_file(dir.path(), "/etc/hosts").is_none());

        let project = dir.path().join("projects/a1");
        std::fs::create_dir_all(project.join("assets")).unwrap();
        std::fs::write(project.join("assets/icon.png"), b"x").unwrap();
        std::fs::write(project.join("project.json"), b"{}").unwrap();
        assert!(asset_file(dir.path(), "projects/a1/assets/icon.png").is_some());
        assert!(asset_file(dir.path(), "projects/a1/project.json").is_none());

        let person = dir.path().join("people/p1");
        std::fs::create_dir_all(&person).unwrap();
        std::fs::write(person.join("picture.jpg"), b"x").unwrap();
        std::fs::write(person.join("favorites.json"), b"{}").unwrap();
        assert!(asset_file(dir.path(), "people/p1/picture.jpg").is_some());
        assert!(asset_file(dir.path(), "people/p1/favorites.json").is_none());
        assert!(asset_file(dir.path(), "people/../secret.txt").is_none());
        assert!(asset_file(dir.path(), "projects/a1/assets").is_none());
    }
}
