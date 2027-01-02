// Which picture a file or folder gets in a project's files (FilesPane.tsx):
// the colour icons of vscode-icons (MIT, https://github.com/vscode-icons/vscode-icons),
// by Iconify's names. fileIcons.vite.ts reads this list too, and puts only
// these pictures in the app (`virtual:file-icons`).

/** Files known by their whole name, in lower case. */
const NAMES: Record<string, string> = {
  "package.json": "npm",
  "package-lock.json": "npm",
  ".npmrc": "npm",
  ".gitignore": "git",
  ".gitattributes": "git",
  ".gitmodules": "git",
  dockerfile: "docker",
  ".dockerignore": "docker",
  makefile: "makefile",
  "cargo.toml": "cargo",
  "cargo.lock": "cargo",
  "tsconfig.json": "tsconfig",
  "agents.md": "agents",
  "claude.md": "claude",
  "requirements.txt": "pip",
  "pyproject.toml": "python",
  "ruff.toml": "ruff",
  "uv.lock": "uv",
  license: "license",
  "license.md": "license",
  "license.txt": "license",
  ".env": "dotenv",
};

/** Files known by their extension. */
const EXTENSIONS: Record<string, string> = {};
const add = (icon: string, extensions: string) => extensions.split(" ").forEach((ext) => (EXTENSIONS[ext] = icon));
add("typescript", "ts mts cts");
add("reactts", "tsx");
add("js", "js mjs cjs");
add("reactjs", "jsx");
add("python", "py pyw ipynb");
add("rust", "rs");
add("go", "go");
add("ruby", "rb");
add("java", "java");
add("kotlin", "kt kts");
add("swift", "swift");
add("c", "c h");
add("cpp", "cpp cc hpp hh");
add("php", "php");
add("lua", "lua");
add("r", "r");
add("sql", "sql");
add("shell", "sh bash zsh fish");
add("powershell", "ps1");
add("html", "html htm");
add("css", "css");
add("scss", "scss sass");
add("vue", "vue");
add("svelte", "svelte");
add("json", "json jsonl ndjson json5");
add("xml", "xml");
add("yaml", "yml yaml");
add("toml", "toml");
add("ini", "ini cfg conf");
add("markdown", "md markdown");
add("text", "txt rst");
add("log", "log");
add("pdf", "pdf");
add("image", "png jpg jpeg gif webp ico bmp tiff heic avif");
add("svg", "svg");
add("video", "mp4 mov webm mkv avi m4v");
add("audio", "mp3 wav m4a aac flac ogg opus");
add("zip", "zip tar gz tgz bz2 xz 7z rar");
add("excel", "xlsx xls ods");
add("csv", "csv tsv");
add("cert", "pem crt cer p12 pfx");
add("key", "key");

/** Folders known by their name, in lower case; the others are plain. */
const FOLDERS: Record<string, string> = {
  scripts: "script",
  views: "view",
  assets: "asset",
  node_modules: "node",
  src: "src",
  test: "test",
  tests: "test",
  docs: "docs",
  dist: "dist",
  build: "dist",
  out: "dist",
  public: "public",
  config: "config",
  ".git": "git",
};

/** The picture for a file, by Iconify's name. */
export function fileIcon(name: string): string {
  const lower = name.toLowerCase();
  if (NAMES[lower]) return `file-type-${NAMES[lower]}`;
  if (lower.startsWith(".env.")) return "file-type-dotenv";
  const dot = lower.lastIndexOf(".");
  const type = dot > 0 ? EXTENSIONS[lower.slice(dot + 1)] : undefined;
  return type ? `file-type-${type}` : "default-file";
}

/** The picture for a folder, open or closed, by Iconify's name. */
export function folderIcon(name: string, open: boolean): string {
  const type = FOLDERS[name.toLowerCase()];
  return (type ? `folder-type-${type}` : "default-folder") + (open ? "-opened" : "");
}

/** Every picture the two above can give. */
export function allFileIcons(): string[] {
  const types = [...Object.values(NAMES), ...Object.values(EXTENSIONS), "dotenv"].map((t) => `file-type-${t}`);
  const folders = ["default-folder", ...Object.values(FOLDERS).map((t) => `folder-type-${t}`)].flatMap((f) => [f, `${f}-opened`]);
  return [...new Set(["default-file", ...types, ...folders])].sort();
}
