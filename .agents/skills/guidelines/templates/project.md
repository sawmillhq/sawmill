---
name: project
description: What this project is and how it's built — its commands (install, checks, run, updates, audit), its security questions, how it's released, and its gotchas. Read it with the guidelines skill before any work in this repo; the other skills point here for the project's own details.
---

# <Project name>

<!-- This file is the project's own; the other skills point here. Replace
     each <placeholder>, and delete each section the project doesn't
     need. Where this file and another skill differ, this file wins. -->

<Two or three lines: what the project is, what it's built with, and where
its main parts live.>

## Setup

- Install the dependencies (also in a new worktree): `<install command>`.
- The dependency manifests: `<package.json, pyproject.toml, Cargo.toml>`.

## Checks

CI runs these too. Run the ones for the parts you touched.

- `<format check>`, `<lint>`, `<typecheck>`
- `<tests>`

## Run

- Start the app: `<dev command>`, on `<local url>`.
- <What it takes to reach what you change: a test account, seed data.>

## Upkeep

- What has a newer version: `<outdated command>`.
- Known vulnerabilities: `<audit command>`.

## Security

- <A place where this project can be misused, and what to ask of it.>

## Release

- The workflow a version tag runs: `.github/workflows/<release workflow>`.
- The release works when: <the download installs, or the site answers>.

## Unattended work

<!-- Delete this section, and nothing merges without review. -->

- Always for review here: <where a mistake costs money or trust: prices,
  payments, legal text, sign-in, stored data and its migrations>, and
  <the build and deploy configuration>.
- <What this project adds to "Merge without review" or takes out.>

## Architecture

<!-- Delete what the architecture skill can find on its own. -->

- The parts and where they live: <`apps/web`, `server/` …>.
- Entry points and boundaries: <`server/main.py`, `migrations/` …>.
- The concepts, in the product's words: <account, project, invoice …>.
- The flows that matter most: <signing in, placing an order …>.
- Link `docs/architecture.md` from: <`README.md`, under "Development">.

## Website

<!-- Delete this section if the project isn't a website. -->

- Build: `<build command>`, into `<dist/>`.
- Serve the build: `<preview command>`, on `<local url>`.
- The live site: `https://<your domain>/`.

## Gotchas

<!-- One entry per thing that went wrong once and would go wrong again.
     When a group of entries is about one kind of work, move it to a
     section or a skill of its own. -->

- <What surprised you>: <why it happens>, so <what to do instead>
  (`<file or function>`).
