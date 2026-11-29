# AITestHub Ego UI 测试 Skill

**用本地 AI 与 Ego 执行已批准的 Web UI 测试，把真实操作和证据回传到团队测试记录。**

`ath-web-execute` · [AITestHub](https://github.com/99Like-wjj/AITestHub) · [English](README.en.md) · [Skill 使用入口](skills/ath-web-execute/SKILL.md)

[快速上手](#quick-start) · [宿主与使用边界](#hosts) · [源码验证与维护](#maintenance)

<a id="quick-start"></a>

## 快速上手

1. **确认本地能力**：核对本地 AI 宿主、Ego、官方 MCP 和可信宿主端口，确认项目、环境、账号及允许的操作。
2. **领取固定范围**：用 `ath-web-execute` 领取已批准的 UI 计划修订或固定直接复测范围。AI 根据现场选择验证方式，保留实际动作和结果。
3. **回传证据与状态**：按 v2 上报实际观察、附件、判定与原始回执。中断恢复保留原运行；修复后的验证走新的复测运行。

> 可以这样对 AI 说：用 `ath-web-execute` 执行已批准的示例 UI 计划，只用指定测试环境。逐条回传实际结果和证据，发现不明确的写入结果先只读核对。

还没有待审批的用例？从 [Case Design](https://github.com/99Like-wjj/AITestHub-CaseDesign-Skill) 开始，先设计草稿并在平台评审。

<a id="hosts"></a>

## 宿主与使用边界

执行只在用户本地进行；仓库不包含服务端 UI 执行器或隐藏模型。平台展示报告和复测，回传不会自动关闭缺陷。未知副作用不能重放；旧 journal 不静默迁移。

先构建，再从 `skills/ath-web-execute/` 运行 `node scripts/tool.mjs tool-info` 核对完整性。[独立 CLI](src/cli.ts)仅检查完整性或离线校验所选 JSON（范围、批次或归档）。真实交付由可信宿主调用 [runV2LocalCommand](src/v2-commands.ts)，注入工具、结果、文件通道、私有工作区与当前身份；该入口不直接操作 Ego 或被测系统。宿主加载、鉴权和 Ego 就绪另行核对。

[Ego 与安全条件](skills/ath-web-execute/references/ego-safety.md) · [v2 执行与交付](skills/ath-web-execute/references/v2-delivery.md) · [本地命令与恢复](skills/ath-web-execute/references/local-workflow.md) · [恢复契约](skills/ath-web-execute/references/recovery-contract.md) · [官方 MCP 客户端文档](https://github.com/99Like-wjj/AITestHub/blob/main/tooling/local-client/README.md)

<a id="maintenance"></a>

## 源码验证与维护

使用 [package.json](package.json) 锁定的工具版本和仓库锁文件。下面是源码维护命令，不是宿主安装命令。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm build
pnpm skill:validate
```

`pnpm skill:validate` 需要命令行可用的 Python（`python`），检查入口、引用、版本与生成文件完整性，不跑真实浏览器。

运行时构建产物、复制的契约及完整性输出由构建生成并被 Git 忽略；发行包包含它们。已冻结的历史归档不会被源码维护覆盖。本仓库不是独立的 `ai-testing-ego-lite` Skill。

修改前请阅读 [AGENTS.md](AGENTS.md)、[贡献指南](CONTRIBUTING.md)、[开发规范](docs/development/README.md)和 [审查清单](docs/development/review-checklist.md)。提交前运行 `pnpm quality:check`。源码检查不代替真实宿主、权限或业务验收。

真实资料、凭据、运行证据和私有测试不进入公开源码。

[安全说明](SECURITY.md) · [源码发布范围](SOURCE_PUBLICATION.md) · [MIT](LICENSE)
