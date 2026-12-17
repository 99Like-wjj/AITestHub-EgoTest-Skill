# 在实际操作现场留证

本规则适用于新的 UI 计划执行和直接复测。既有独立归档按原事实导入。恢复原轮沿用原始账本和对应工具包。下文示例中的 page 是已获准的当前 Ego 页面。先读当前安装版指南，由可信宿主提供身份、私有工作区、文件与官方 MCP 端口。

## 典型用法

宿主从本包 `scripts/runtime/index.mjs` 导入下列函数。只用已核对的项目、已领运行和已授权页面。每轮重新取当前页面和控制权，宿主在 `authorized` 内用当前控制状态、登录身份和实际授权范围判断。失效时返回 false，用户接管时停止，不能自动夺回。

```js
const ego = createEgoEvidenceSession(page, {
  runId,
  origin: approvedOrigin,
  authorized: checkCurrentPermission,
  readConversations: readScopedDialogs,
  interfaces: approvedRoutes,
});
const ports = { ...verifiedHostPorts, ego };
const command = (command, extra = {}) =>
  runV2LocalCommand(ports, { command, runId, ...extra });

const { capture } = await runEgoStep(ports, {
  runId, runItemId, actionOrdinal: 1, kind: 'ui',
}, async () => {
  // 已核对的业务动作与可观察等待条件。写入操作仍须按原规则先登记在途意图。
  return await readCurrentList();
});
```

普通页面可省略 `readConversations`。不采接口时省略 `interfaces`。一个实际 UI 动作用一次 `runEgoStep`，从 1 开始，按同一固定项的真实顺序编号。受测 AI 交互必须选 `kind: 'conversation'`。函数自动开步，业务回调只调用一次，在返回或报错时尝试按授权留住现场。程序在内存捕获当前完整视口 PNG，检查文档、缩放、尺寸与解码，复查私有目录中的原件和摘要，再登记本步。无需把图片送入模型另做质检。

如需跨轮保留同一步，可显式调用 `step-open`，传入 runItemId、actionOrdinal 和 kind，取得 stepId。动作后用 `step-close` 传入 stepId，离开前确认成功。跨轮保留原 stepId。这里的 stepId 与 `begin-action` 的在途意图标识各自独立。一次实际步骤可能涉及多条意图。原有业务判断、未知写入追查和授权边界不变。

遇到异常先用 `read-case` 查原步骤和原件。页面和状态均未变且允许时可在同一步继续 `step-close`，只补取缺失的材料。不要重跑业务回调。确实不能采集时在该命令用 `viewportGap` 或 `conversationGap` 说明真实原因。已保存的原图不能改成未采集。窗口变动、截断、文件损坏、缺权限、流中断和传输失败分别说明。未执行只记实际原因。

## 被测 AI 对话

宿主的 `readConversations({runItemId, actionOrdinal})` 只读本次授权的实际会话，返回 `ConversationSnapshot[]`，具体类型见 [运行时声明](../scripts/runtime/index.d.mts)。不得用执行 AI 复述替代原文。优先接入被测产品的已授权完整记录、真实可见的流事件。也可按当前页已核实的消息选择器读取可见文本。

```js
const readScopedDialogs = async ({ actionOrdinal }) => [
  await readVisibleConversation(page, {
    session: approvedAlias,
    root: currentTestThreadSelector,
    idAttribute: 'data-message-id',
    rows: [
      { selector: '.question', event: 'input.message' },
      { selector: '.visible-answer', event: 'ai.text' },
      { selector: '.card', event: 'confirmation.card' },
      { selector: '.selection', event: 'confirmation.choice' },
    ],
    focusIds: currentMessageIds(actionOrdinal),
    coverage: 'partial',
    state: 'unknown',
    basis: '本次只取得已挂载消息',
    missing: ['未取得生成结束事件'],
  }),
];
```

示例选择器须换成真实页面的可见消息和稳定标识。虚拟列表在内容消失前用 `capture-dialog` 传 stepId 增量保存，切页或复用标签前先保存已有内容。收步时自动再读一次。已有完整末段并且现场已离开，可用 `useSavedDialog: true` 以已有记录收步。不能以固定等待推断结束，也不能把渲染文本标成原始 Markdown。

每个会话用一个稳定的 session 别名，重开沿用，新会话更换。每个原始事件保留独立 eventId、真实顺序、event 和 data。按源保留时间戳、消息标识、原文或增量、格式、选择、附件及可见工具事件。focusEventIds 只选本步相关事件。重试、重新生成、不同分片与版本使用不同事件标识。只有相同标识且内容一致时才合并。原附件另按权限登记，事件用 evidenceRef 或来源引用关联。每轮记录覆盖程度、实际结束状态和依据。流被取消或断开时保留已取得的完整原文并记录真实状态。未采齐写 missing。过滤不相关历史、隐藏推理、密码、令牌和无关个人资料，不从原始网络包直接复制。

## 可选请求与响应

`interfaces` 只登记用户授权的精确方法、来源、路径和安全字段。前后端跨来源时分别核对。示例为 `[{origin: approvedApiOrigin, path: '/api/save', method: 'POST', requestFields: ['choice'], responseFields: ['code','data.choice']}]`。WebSocket 用同站点的 HTTP 或 HTTPS 来源和 WS 方法。选定页面的 CDP 事件队列由本段独占。不要与读取该队列的其他插件交错运行。

1. 需要时在操作前用 `network-start` 开启被动观测。随后按正常路径操作。一个页面一轮使用同一个 ego 实例。在同一 Ego 脚本内完成候选读取和选传。
2. 用 `network-candidates` 取少量元数据。默认返回最近 10 项，可给 limit 1 至 128。按实际请求键、业务对象和操作核对。没有请求也能正常交付。可按 [常见场景](experience-result-reporting.md) 自主决定选传哪些资料。
3. 对确定要保留的那条用 `network-select` 传入 requestKey。保存的是经字段过滤的请求和响应摘录。截断、跳转、已发未回、超时、流断开和可见状态如实标出。可按业务所需选择多份。无法确认归属就先留在整项，不按相邻时间自动关联。没有选择的报文不写文件、不上传。
4. 用 `network-stop` 停止并清除本段内存。来源、身份、权限改变或用户接管时立即停止，丢弃未确认范围的数据。不能为取证回放请求。该方式不注入页面代码，不采数据库。

该适配器只处理当前页 CDP 提供的已匹配 Fetch、XHR、EventSource 和 WebSocket 事件。每段最多 128 条请求，JSON 字段窗口 512 KiB，流式消息按请求最多 1000 段，整段流式摘录上限 2 MiB。只选白名单中的安全标量或空数组。非完整 JSON、二进制、认证信息和未授权字段不作为正文保留。无法读取时只记实际可得部分。接口摘录不能替代完整对话。

## 入账与交付

用例结束用 `collect-evidence` 传 runItemId，取各步的 evidenceRefs 和 gaps。工具按会话合并增量，保留各步消息位置和原始事件来源。每步用 `observe` 关联本步实际证据。额外日志、特写和实际下载文件按 `index-evidence` 录入，局部截图标 partial。不能把手工标注的 viewport 当主图。

`record-result` 按实际顺序传 actualActions、observations 和 assertionResults，观察用 actionOrdinals 提供明确归属。工具从采集账本组装 actionEvidence，自动保留所有主图和完整对话，额外材料按观察关联。冻结步骤的序号与实际动作的序号不得混用。对结果证据全集逐件执行 `upload-evidence`，按原文件身份查回执。用 `prepare-delivery`、`v2-preflight` 及 `v2-dispatch` 沿原契约提交。上传不明先 `recover-file`，不换号、不覆盖旧文件。不要把回执中的内部标识复制给测试人员。
