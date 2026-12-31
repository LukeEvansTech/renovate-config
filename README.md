# renovate-config

My shared [Renovate](https://docs.renovatebot.com) configuration. One place to
define house defaults so every repository behaves consistently and improvements roll
out automatically.

## Usage

In any repository, create `.renovaterc.json5` (or `renovate.json`) with:

```json5
{
  $schema: "https://docs.renovatebot.com/renovate-schema.json",
  extends: ["github>LukeEvansTech/renovate-config"],
}
```

Add repo-specific settings (custom `packageRules`, `ignorePaths`, `schedule`,
non-standard manager file patterns, …) below the `extends` line as needed.

## What it does

It layers house defaults on top of the
[`home-operations/renovate-presets`](https://github.com/home-operations/renovate-presets)
bundle. From that base you get:

- `config:recommended`, `docker:enableMajor`
- GitHub Action digests pinned to SemVer (`helpers:pinGitHubActionDigestsToSemver`)
- Branch-based automerge, dependency dashboard, no rate limiting
- The `# renovate:` annotated manager plus OCI / CNPG / Talos / Grafana custom managers
- A semantic-commit policy and registry aliases

House additions on top:

- `docker:pinDigests` — also pin container image digests
- `:timezone(Europe/London)`
- GitHub Copilot requested as reviewer on every PR
- `dependencies` label, security labelling for vulnerability alerts
- Quieter dashboard notifications
- No Mend announcements at the top of PRs (`prHeader: ""` overrides the hosted app's
  header; the dependency dashboard still shows them)

**Automerge is broad, and gated on CI.** By default a `minor`, `patch`, `digest`
or `pin` update auto-merges once checks are green, as a CI-gated PR merge
(`automergeType: "pr"`, `platformAutomerge: false`, `ignoreTests: false`).

These updates never auto-merge. Their PRs open as normal, turn green, and wait
for a manual merge:

- Every `major` update: no automerge rule matches it.
- Every update of the `terraform`, `terraform-version`, `terragrunt` and
  `terragrunt-version` managers, unless the repository adds the
  [plan-gated opt-in](#opt-in-plan-gated-terraform-automerge).
- Every update of a container image with `doco-cd` in its name, grouped into one
  PR.

One update type waits first: a `digest` update of a third-party GitHub Action
means that an existing tag now points to another commit, so it needs one tick on
the repository's Dependency Dashboard. After the tick it opens its PR and
auto-merges on green like the rest.

An update of the `home-operations/renovate-presets` base preset waits for the
same tick, whatever its type: a new release changes the update rules of every
repository that extends this one, so it is read first. After the tick it opens
its PR. Major releases need a manual merge. Other eligible updates auto-merge
on green.

`minor` and `patch` updates of charts from an HTTP Helm repository need a manual
merge: the PR opens after the two-day wait and a person decides. OCI charts are
container images to Renovate and keep auto-merging.

Because `platformAutomerge` is `false`, Renovate self-gates on CI and
self-merges — no branch-protection ruleset is required, and a repository with no CI
checks at all never auto-merges.

## Rolling this out to a new repository

The model is a **denylist**: the preset auto-merges on green, except for the
manual merges listed under [What it does](#what-it-does), and each repository
names only what else must stay human-reviewed. In a Terraform repository, green
provider, module and version PRs wait for you until you add the
[plan-gated opt-in](#opt-in-plan-gated-terraform-automerge).

```json5
{
  $schema: "https://docs.renovatebot.com/renovate-schema.json",
  extends: ["github>LukeEvansTech/renovate-config"],

  packageRules: [
    {
      description: "Protected infra — never auto-merge, manual review only",
      // Must list every datasource the preset auto-merges, or a tier-0 component
      // tracked through another one slips past the guard entirely.
      matchDatasources: ["docker", "helm", "github-releases"],
      matchPackageNames: ["/cilium/", "/cert-manager/", "…"],
      automerge: false,
    },
  ],
}
```

That is the whole per-repo config, plus anything genuinely local: custom
datasources, custom managers, groups, labels, `ignorePaths`.

## Opt-in: plan-gated Terraform automerge

The base preset never auto-merges `terraform`, `terraform-version`, `terragrunt`
or `terragrunt-version` updates, because in an infrastructure repository a merge
to `main` applies. The `terraform-plan-gated` preset turns automerge back on for
their `minor`, `patch`, `digest`, `pin`, `pinDigest` and `lockFileMaintenance`
updates (never `major`), as the same CI-gated PR merge as everything else.

Each of these updates first needs one tick on the repository's Dependency
Dashboard. The new provider or module takes part in its own plan, so a no-op
plan does not show that its code is safe, and CI runs that code as soon as a
pull request exists. Before the tick there is no branch and no run. After it the
update opens its PR and merges by itself on a no-op plan. A later version gets a
new branch and needs its own tick.

It is safe **only** where CI posts a `terraform/plan-noop` commit status on
every pull request that changes Terraform: `success` when the plan has no
changes, `pending` for anything else. With `platformAutomerge: false`, Renovate
merges only once every status is green, so a plan that changes infrastructure
holds the PR open for a person to read and merge by hand. The status does not
need to be a required check. In a repository without that status nothing holds a
changing plan, so extend the preset there only after you have seen CI post the
status on a real pull request.

The preset also sets `rebaseWhen: "behind-base-branch"` for these updates,
overriding the base preset's `conflicted`. A `success` status only says the plan
was a no-op against the `main` it ran on. If `main` moves and the branch still
merges cleanly, `conflicted` would leave the PR on its old base, and Renovate
could merge it on a stale status, so CD would apply a combination nobody
planned. Rebasing whenever the branch falls behind forces a fresh plan against
the current `main` before the merge.

Put it after the base preset and before any local denylist, so the denylist
still wins:

```json5
{
  $schema: "https://docs.renovatebot.com/renovate-schema.json",
  extends: [
    "github>LukeEvansTech/renovate-config",
    "github>LukeEvansTech/renovate-config:terraform-plan-gated",
  ],
  packageRules: [
    // local protected denylist (automerge: false) goes here, last
  ],
}
```

## The one rule: never re-state a preset setting

`packageRules` are **last-match-wins**, and preset rules are evaluated **first**.
So restating a setting locally silently overrides the shared decision — no error,
no warning, and nothing in a diff to notice. Adding `automerge: false` for your
own packages is correct; redeclaring _how_ auto-merge works is not.

Both production incidents in `LukeEvansTech/talos-cluster` were this mistake:

| Local restatement                               | What it reverted                 | Result                                                                                                                                                            |
| ----------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minimumReleaseAge: "2 days"` on a Docker rule  | the preset's Docker soak opt-out | GHCR publishes no release timestamp, so the gate never turned green. **38 of 39 open PRs stuck**, one for five days against a two-day gate ([talos-cluster#3866]) |
| `automergeType: "branch"` + `ignoreTests: true` | the preset's CI-gated PR merge   | branch-merge bypasses the PR, so `claude/renovate-review` posted its verdict **76–93s after** the commit was already on `main` ([talos-cluster#3871])             |

Both looked healthy from the outside. The first kept merging digest and Docker
Hub bumps, which have a working timestamp, so only GHCR versioned bumps stalled.
The second ran the review on every PR and passed it every time — it just could
never block anything.

If house behaviour needs to change, **change it here**. Every repository picks it up.

### Two traps worth knowing

- **`minimumReleaseAge` is a permanent block on GHCR/quay**, not a soak. Those
  registries expose no reliable release timestamp, so the gate never turns green.
  The preset opts the `docker` datasource out for this reason, then gives Docker
  Hub images their two-day soak back, because Docker Hub does give a release date.
  Images from every other registry merge without a wait. `helm` keeps the
  soak because `index.yaml` carries a `created` timestamp that expires. The
  chart's publisher sets that value, so a person merges `helm` updates.
- **`automergeType: "branch"` cannot be gated by any check**, including an AI
  review, because it never opens a PR. It is also incompatible with a
  `pull_request` branch-protection rule, failing with _"Unknown error when
  attempting branch automerge"_ — so it buys nothing.

[talos-cluster#3866]: https://github.com/LukeEvansTech/talos-cluster/pull/3866
[talos-cluster#3871]: https://github.com/LukeEvansTech/talos-cluster/pull/3871

## How updates flow

- **This repository → home-operations** uses a full commit in the first
  `extends` entry of `default.json`. Keep the release number at the end of
  the description directly above it. The regular expression manager in
  [`.renovaterc.json5`](./.renovaterc.json5) tracks both together. A release
  change or a new commit for the same release waits for dashboard approval.
- **Consumer repositories → this repository:** they extend `github>LukeEvansTech/renovate-config`
  (tracking `main`), so they pick up changes here automatically with nothing to bump.
