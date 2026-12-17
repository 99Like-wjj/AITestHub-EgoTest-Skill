# AITestHub 本地 Web UI 执行 Skill

[English](README.en.md) · [AITestHub 平台](https://github.com/99Like-wjj/AITestHub) · [Skill 使用入口](skills/ath-web-execute/SKILL.md)

**[下载 ath-web-execute 0.2.18 正式版](https://github.com/99Like-wjj/AITestHub-EgoTest-Skill/releases/download/v0.2.18/ath-web-execute-0.2.18.zip)** · [校验文件](https://github.com/99Like-wjj/AITestHub-EgoTest-Skill/releases/tag/v0.2.18)

将 ZIP 解压到宿主的 Skill 目录，保留完整的 `ath-web-execute` 文件夹，重新打开会话。每个实际步骤保留一张完整视口图，AI 场景保留完整对话。接口摘录按需选传。

`ath-web-execute` 让用户的本地 AI 领取已批准的 UI 测试计划或固定的直接复测范围，用 Ego 操作浏览器。AI 在现场选择验证路径，把看到的结果和证据关联到具体断言。团队成员可以从平台报告回看一次失败是怎样发生的。

<a id="quick-start"></a>

## 跑一条已批准的用例

假设批准的用例要求核对订单列表与详情的支付状态。AI 可以从列表打开订单，核对编号和状态，记录实际动作。若同一订单在两处显示不同，就分别写出观察，并把对应证据关联到这条断言。

| 谁来做             | 这一轮做什么                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| 测试人员           | 明确项目、环境、账号、允许的操作和已批准的 UI 计划修订。有固定的直接复测范围时，也可以从该范围开始。       |
| 本地 AI 与 Ego     | 领取并保存本轮固定的用例和预期。AI 根据现场选择路径，Ego 执行浏览器操作。AI 记录实际观察、判断及证据缺口。 |
| AITestHub 与评审人 | 平台接收运行进度、逐项结果和证据，在报告中关联到本轮范围。人可以复核判断、登记或关联缺陷、安排复测。       |

> 用 `ath-web-execute` 在指定演示环境执行已批准的“订单状态查询”UI 计划。逐项核对订单列表和详情的状态，把实际操作、观察和证据回传到原运行。

下图由 Ego 在 AITestHub 0.1.19 实际页面截取，使用公开演示数据。

![报告复核中的用例预期、实际观察和本轮步骤](docs/readme/execution-report.png)

图中展示报告如何组织一次失败的材料。要准备可执行的范围，先设计用例并在平台评审。[用例设计 Skill](https://github.com/99Like-wjj/AITestHub-CaseDesign-Skill)

每个实际 UI 步骤保存一张独立的完整视口截图，涉及 AI 时保留完整对话。可选传对判断有帮助的接口摘录和文件。[逐步取证](skills/ath-web-execute/references/step-capture.md)说明如何按动作查找图片、对话和缺口。执行范围带 `resultPolicy: prerequisite-defect.v1` 时，阻塞结论需要指向有证据的必经前置缺陷，并写清下游哪个动作无法开展。结束前可回看尚未判定的目标及证据缺口。 [选证规则](skills/ath-web-execute/references/experience-result-reporting.md) · [剩余目标](skills/ath-web-execute/references/local-workflow.md)

<a id="hosts"></a>

## 中断、复测和已完成的本地测试

- **执行中断。** 继续原运行时，使用原运行标识、冻结范围和本地记录。某个写入已经发出、结果却不确定时，先只读核对原状态和回执。
- **修复后再测。** 新复测有自己的运行记录。评审人可以同时回看首次失败、人工结论和本次复测，再处理缺陷状态。
- **已有独立执行。** 已经在本地完成的 UI 测试可以按独立归档流程提交其实际结果和证据，平台单独展示归档来源。[独立归档](skills/ath-web-execute/references/independent-archives.md)

宿主需要可用的本地 AI、Ego、官方 MCP 及可信工具、结果、文件通道、私有工作区与当前身份。构建后，在 `skills/ath-web-execute/` 下运行 `node scripts/tool.mjs tool-info` 检查完整性。独立 CLI 可离线校验范围、批次或归档 JSON。真实运行的 v2 交付使用宿主注入端口的 `runV2LocalCommand`，浏览器操作由本地 AI 与 Ego 完成。[CLI](src/cli.ts) · [v2 命令入口](src/v2-commands.ts)

[Ego 与宿主条件](skills/ath-web-execute/references/ego-safety.md) · [v2 执行与交付](skills/ath-web-execute/references/v2-delivery.md) · [本地命令](skills/ath-web-execute/references/local-workflow.md) · [原运行恢复](skills/ath-web-execute/references/recovery-contract.md) · [官方 MCP 客户端](https://github.com/99Like-wjj/AITestHub/blob/main/tooling/local-client/README.md)

<a id="maintenance"></a>

## 从源码构建与验证

使用 [package.json](package.json) 锁定的工具版本。`pnpm skill:validate` 需要命令行可用的 `python`，用于检查入口、引用、版本和生成文件的完整性。宿主安装、鉴权和实际 Ego 执行需在使用环境核对。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm build
pnpm skill:validate
```

发行包包含构建生成的运行文件、契约和完整性记录。旧版运行账本用对应版本核对，历史归档保留原字节。本仓库提供与 AITestHub 相连的执行流程，独立的 `ai-testing-ego-lite` 是另一个 Skill。

提交前运行 `pnpm quality:check`。私有测试和真实证据保存在仓库外。[协作约定](AGENTS.md) · [贡献指南](CONTRIBUTING.md) · [开发规范](docs/development/README.md) · [审查清单](docs/development/review-checklist.md) · [安全说明](SECURITY.md) · [源码发布范围](SOURCE_PUBLICATION.md) · [MIT 许可](LICENSE)
