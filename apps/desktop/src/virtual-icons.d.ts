// Made by icons.vite.ts.
declare module "virtual:icons" {
  /** `[value, name, section, svg]` for each icon and emoji, icons first. */
  const list: [string, string, string, string][];
  export default list;
}

// Made by fileIcons.vite.ts.
declare module "virtual:file-icons" {
  /** The pictures of files and folders (fileIcons.ts), by name, each as an address for an `<img>`. */
  const pictures: Record<string, string>;
  export default pictures;
}
