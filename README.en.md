# AITestHub Local Web UI Execution Skill

[简体中文](README.md) · [AITestHub](https://github.com/99Like-wjj/AITestHub/blob/main/README.en.md) · [Skill instructions](skills/ath-web-execute/SKILL.md)

**[Download ath-web-execute 0.2.18](https://github.com/99Like-wjj/AITestHub-EgoTest-Skill/releases/download/v0.2.18/ath-web-execute-0.2.18.zip)** · [Checksums](https://github.com/99Like-wjj/AITestHub-EgoTest-Skill/releases/tag/v0.2.18)

Extract the ZIP into your host’s skills directory. Keep the entire `ath-web-execute` folder, then start a new session. Each action keeps its own viewport image. AI tests also retain the conversation. Attach relevant request and response fields when they help explain a result.

With `ath-web-execute`, a user's local AI claims an approved UI plan or a fixed direct-retest scope and operates the browser through Ego. The AI chooses a path based on the page in front of it and ties its observations and evidence to the case assertions. Teammates can open the report to see how a failure occurred.

<a id="quick-start"></a>

## Run an approved case

Suppose the approved case requires the order list and detail view to agree on payment status. The AI can open an order from the list, check the order ID and state, and record the actions it took. If the same order shows two different states, it records both observations and links the evidence to the assertion.

| Who                        | Responsibility for this run                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tester                     | Specify the project, environment, account, permitted actions, and approved UI plan revision. A fixed direct-retest scope can also be the starting point.                        |
| Local AI and Ego           | Claim the cases and expectations frozen for this run. The AI chooses the route, Ego operates the browser, and the AI records observations, judgments, and gaps in the evidence. |
| AITestHub and the reviewer | The platform accepts progress, case results, and evidence against the run's scope. A person reviews the verdict, files or links an issue, and arranges a retest.                |

> Use `ath-web-execute` to run the approved Order status lookup UI plan in the specified demo environment. Compare the list and detail views for each case. Return the actual actions, observations, and evidence to the original run.

Captured in Ego on AITestHub 0.1.19. The interface is in Chinese and the project uses sample data.

![Report review with expected behavior, observations and actions](docs/readme/execution-report.png)

It illustrates how a report presents the evidence for a failure. To prepare a scope, design the cases and review them in AITestHub first. [Case Design Skill](https://github.com/99Like-wjj/AITestHub-CaseDesign-Skill/blob/main/README.en.md)

Use [step capture](skills/ath-web-execute/references/step-capture.md) to save an independent viewport image for each actual UI step and the full authorized conversation for AI scenarios. Attach selected request or response fields and files only when useful. When the scope includes `resultPolicy: prerequisite-defect.v1`, a blocked result cites evidence for the failed prerequisite and identifies the downstream action that could not run. Before ending the run, review the objectives that still need a verdict or evidence. [Evidence selection](skills/ath-web-execute/references/experience-result-reporting.md) · [Remaining objectives](skills/ath-web-execute/references/local-workflow.md)

<a id="hosts"></a>

## Interruptions, retests, and earlier local runs

- **An interrupted run.** Resume with the original run ID, frozen scope, and local journal. If a write was sent but the outcome is uncertain, check the original state and receipt using read-only operations.
- **A retest after a fix.** A new retest has a separate run record. The reviewer can compare it with the first failure and human assessment before updating the issue.
- **A completed local test.** An independent UI run can be archived with its actual results and evidence. The platform identifies the archive as a separate source. [Independent archives](skills/ath-web-execute/references/independent-archives.md)

The host needs local AI, Ego, official MCP, and trusted ports for tools, results, file transfer, and the private workspace, plus the current identity. After building, run `node scripts/tool.mjs tool-info` from `skills/ath-web-execute/` to check integrity. The CLI can validate scope, batch, and archive JSON offline. Delivery uses `runV2LocalCommand` with the host-supplied ports. The local AI and Ego operate the browser. [CLI](src/cli.ts) · [v2 commands](src/v2-commands.ts)

[Ego and host requirements](skills/ath-web-execute/references/ego-safety.md) · [v2 execution and delivery](skills/ath-web-execute/references/v2-delivery.md) · [Local commands](skills/ath-web-execute/references/local-workflow.md) · [Run recovery](skills/ath-web-execute/references/recovery-contract.md) · [Official MCP client](https://github.com/99Like-wjj/AITestHub/blob/main/tooling/local-client/README.md)

<a id="maintenance"></a>

## Building and checking the source

Use the versions pinned in [package.json](package.json). `pnpm skill:validate` requires `python` on the command path and checks the entry point, references, versions, and generated files. Verify host installation, authentication, and Ego execution in the intended environment.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm build
pnpm skill:validate
```

The distribution includes generated runtime files, contracts, and integrity records. Use the matching version to inspect an older journal and preserve the original archive bytes. This repository provides the AITestHub-connected execution workflow. The standalone `ai-testing-ego-lite` project supplies a separate Skill.

Run `pnpm quality:check` before submitting changes. Keep private tests and real evidence outside the repository. [Agent instructions](AGENTS.md) · [Contributing](CONTRIBUTING.md) · [Development standards](docs/development/README.md) · [Review checklist](docs/development/review-checklist.md) · [Security](SECURITY.md) · [Publication scope](SOURCE_PUBLICATION.md) · [MIT license](LICENSE)
