# AITestHub Ego UI Test Skill

**Run approved web UI tests with local AI and Ego, then return observed actions and evidence to your team's test records.**

`ath-web-execute` · [AITestHub](https://github.com/99Like-wjj/AITestHub) · [简体中文](README.md) · [Skill entry point](skills/ath-web-execute/SKILL.md)

[Quick start](#quick-start) · [Hosts and boundaries](#hosts) · [Source checks and maintenance](#maintenance)

<a id="quick-start"></a>

## Quick start

1. **Verify local prerequisites: ** Check the local AI host, Ego, official MCP, and trusted host ports. Confirm the project, environment, account, and allowed actions.
2. **Claim fixed scope: ** Use `ath-web-execute` to claim an approved UI plan revision or a fixed direct-retest scope. The AI chooses how to verify outcomes and records the actions and results it actually observes.
3. **Deliver evidence and status: ** Use v2 delivery for observations, artifacts, verdicts, and original receipts. Resume an interrupted run under its original identity and start a new retest for a fix.

> Example prompt: Use `ath-web-execute` for the approved sample UI plan in the named test environment only. Return actual results and evidence. If a write outcome is uncertain, check it read-only before doing anything else.

Need cases to review? Start with [Case Design](https://github.com/99Like-wjj/AITestHub-CaseDesign-Skill), then review the drafts in AITestHub.

<a id="hosts"></a>

## Hosts and boundaries

Execution stays on the user's machine; the repository does not include a server-side UI runner or hidden model. AITestHub shows reports and retests, and delivery does not close defects automatically. Never replay an uncertain side effect or silently migrate an old journal.

Build first, then run `node scripts/tool.mjs tool-info` from `skills/ath-web-execute/` to check integrity. The [standalone CLI](src/cli.ts) checks integrity or validates selected scope, batch, and archive JSON offline. Delivery uses [runV2LocalCommand](src/v2-commands.ts) with host-injected tools, results, file channel, private workspace, and principal. It does not operate Ego or the system under test. Check host loading, authentication, and Ego readiness separately.

[Ego and safety prerequisites](skills/ath-web-execute/references/ego-safety.md) · [v2 execution and delivery](skills/ath-web-execute/references/v2-delivery.md) · [Local commands](skills/ath-web-execute/references/local-workflow.md) · [Recovery contract](skills/ath-web-execute/references/recovery-contract.md) · [Official MCP client documentation](https://github.com/99Like-wjj/AITestHub/blob/main/tooling/local-client/README.md)

<a id="maintenance"></a>

## Source checks and maintenance

Use the tool versions pinned in [package.json](package.json) and the committed lockfile. These commands maintain the source; they do not install the Skill into a host.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm build
pnpm skill:validate
```

`pnpm skill:validate` needs Python as `python` on the command path. It checks the entry point, references, version, and generated-file integrity without running Ego.

Runtime bundles, copied contracts, and integrity output are generated and ignored by Git. Distribution packages include them. Source maintenance does not overwrite frozen archives. This is distinct from the standalone `ai-testing-ego-lite` Skill.

Before making changes, read [AGENTS.md](AGENTS.md), the [contribution guide](CONTRIBUTING.md), [development standards](docs/development/README.md), and the [review checklist](docs/development/review-checklist.md). Run `pnpm quality:check` before committing. Source checks do not verify live host integration, permissions, or business acceptance.

Keep real project material, credentials, execution evidence, and private tests out of public source.

[Security](SECURITY.md) · [Source publication scope](SOURCE_PUBLICATION.md) · [MIT](LICENSE)
