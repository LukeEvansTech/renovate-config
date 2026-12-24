# renovate-config

Shared [Renovate](https://docs.renovatebot.com) configuration, extended by other repos via `github>LukeEvansTech/renovate-config`, so house defaults (branch-based automerge, digest pinning, London timezone, Copilot review, narrow automerge scope) roll out to consumer repos automatically.

Status: active (last commit 2026-06-23).

## Key files

- `.renovaterc.json5` — the config itself: layers house defaults on top of the `home-operations/renovate-presets` bundle.
- `default.json` — the default preset consumer repos extend; pins the `home-operations/renovate-presets` version, auto-bumped by a self-update customManager.
- `terraform-plan-gated.json` — opt-in preset: Terraform/Terragrunt automerge, safe only where CI posts a `terraform/plan-noop` status.
- `README.md` — usage instructions for consumer repositories and how updates flow both directions (this repository ↔ home-operations upstream, this repository ↔ consumer repositories).
- `FINDINGS-json5-prettier.md` — investigation notes on a JSON5/prettier/super-linter CI failure across the repository fleet, and its resolution.

## Notes

No build. CI (`.github/workflows/validate.yml`) runs `renovate-config-validator --strict` on the three config files; a new preset file has to be added to that command.
