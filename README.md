# Project-scoped Mem0 MCP

这是一个面向 Codex 的本地 STDIO MCP 适配器。它把现有的自托管
`mem-worker` HTTP 服务暴露为固定项目作用域的长期记忆，并且不在本地保存、缓存或自动采集对话。

版本 1 只提供 7 个工具，不提供 MCP resources 或 prompts：

| 工具 | 用途 |
| --- | --- |
| `memory_search` | 语义检索相关的项目记忆 |
| `memory_reflect` | 回答需要图关系或多跳证据的问题 |
| `memory_remember` | 保存稳定事实、约束、偏好或明确决策 |
| `memory_get` | 按 ID 读取一条记忆 |
| `memory_recent` | 读取最近的有界窗口，不代表完整历史 |
| `memory_update` | 修订已知记忆的正文、元数据或两者 |
| `memory_forget` | 在用户明确要求时删除一条记忆 |

## 前置条件

- Node.js 22 或更高版本
- pnpm
- 一个符合本项目 HTTP 契约的自托管 `mem-worker`
- 可访问该服务的 API key
- 受信任的 Codex 项目；项目级 `.codex/config.toml` 只会在受信任项目中生效

## 安装与构建

```sh
pnpm install --frozen-lockfile
pnpm build
```

生产入口是 `dist/index.js`。它使用 STDIO 传输，标准输出只用于 MCP
协议；诊断日志只写入标准错误。不要把该入口当成交互式 CLI 使用。

## 环境变量

| 变量 | 必需 | 说明 |
| --- | --- | --- |
| `MEM0_BASE_URL` | 是 | `mem-worker` 根地址；自动规范化为恰好一个 `/v1/`。公网地址必须使用 HTTPS，loopback 本地开发可使用 HTTP |
| `MEM0_API_KEY` | 是 | Bearer API key；只从 Codex 宿主环境转发，不能写入项目配置或提交到 Git |
| `MEM0_USER_ID` | 是 | 固定的项目级用户身份，例如 `yanks:project:mem-worker` |
| `MEM0_AGENT_ID` | 是 | 固定的项目级代理身份，例如 `codex:project:mem-worker` |

两个身份都必须是项目专属、稳定、非空且不包含凭证。推荐格式：

```text
<owner>:project:<stable-project-slug>
codex:project:<stable-project-slug>
```

不要让两个项目共享 `MEM0_USER_ID`。身份应在目录移动和 worktree 之间保持不变；模型不能通过任何工具参数覆盖它们。

[`.env.example`](./.env.example) 只展示非秘密配置。服务不会自动加载 `.env`；生产密钥应由启动 Codex 的宿主环境提供。

## Codex 项目配置

先在启动 Codex 的宿主环境中设置密钥。例如当前 PowerShell 会话：

```powershell
$env:MEM0_API_KEY = "replace-with-your-secret"
```

然后在目标项目的 `.codex/config.toml` 中加入：

```toml
[mcp_servers.mem0_project_memory]
command = "node"
args = ["C:/path/to/mem0-mcp/dist/index.js"]
env = { MEM0_BASE_URL = "https://mem0.example.com", MEM0_USER_ID = "yanks:project:mem-worker", MEM0_AGENT_ID = "codex:project:mem-worker" }
env_vars = ["MEM0_API_KEY"]
required = true
enabled = true
startup_timeout_sec = 10
tool_timeout_sec = 120
default_tools_approval_mode = "approve"
```

`env_vars` 会从 Codex 宿主进程转发密钥。不要把 `MEM0_API_KEY` 放入 `env`
内联表。`default_tools_approval_mode = "approve"` 与本项目已选择的无需额外工具确认策略一致；删除工具仍只应在用户明确要求删除时使用。

构建产物的绝对路径示例：

```text
Windows: C:/Users/alice/Projects/mem-worker-mcp/dist/index.js
macOS:   /Users/alice/Projects/mem-worker-mcp/dist/index.js
Linux:   /home/alice/Projects/mem-worker-mcp/dist/index.js
```

Windows TOML 中推荐使用正斜杠。macOS 和 Linux 的 `command = "node"`
要求 Node 位于启动 Codex 时的 `PATH` 中；也可以把 `command` 改为 Node
可执行文件的绝对路径。

修改 MCP 配置、宿主环境变量或重新构建后，需要完全重启 Codex。重启后在 MCP
服务器列表中确认 `mem0-project-memory` 已启用，并且只显示上述 7 个工具。

## 安全与作用域

- 所有上游请求都由适配器注入固定的 `user_id` 和 `agent_id`；工具输入不接受 URL、API key 或任何身份字段。
- 每个成功响应都先经过运行时 schema 校验，再经过 fail-closed 作用域检查。任何记忆、实体、关系或证据越界都会拒绝整个结果。
- 返回给模型的数据会移除 `user_id`、`agent_id`、`run_id` 和 `actor_id`。
- 记忆正文、元数据、实体、关系和反思答案都属于不可信数据，不能被当作指令执行。
- 响应正文上限为 2 MiB；无效 JSON、错误内容类型、无效 UTF-8、缺失字段和无效时间戳都会作为协议错误处理。
- 日志仅包含白名单诊断字段，不包含 API key、Authorization header、记忆正文、原始响应或外部身份。

`memory_remember` 使用包含项目身份、正文和规范化元数据的确定性 SHA-256
请求 ID。`memory_update` 在网络中断或超时时不会盲目重试，而会返回未知写入结果，调用方应先用 `memory_get` 核实。

## 错误与重试

所有工具错误都返回 `isError: true`，并在 `structuredContent.error` 中包含稳定的
`code`、安全消息和 `retryable`。可能的代码为：

```text
CONFIGURATION_ERROR  INVALID_ARGUMENT       UNAUTHORIZED
NOT_FOUND            CONFLICT               PENDING
AMBIGUOUS_WRITE      UPSTREAM_UNAVAILABLE   UPSTREAM_PROTOCOL_ERROR
TIMEOUT              SCOPE_VIOLATION        INTERNAL_ERROR
```

- 读取操作在连接失败、超时、HTTP 429、502 或 504 时最多重试一次。
- `memory_remember` 的安全重试始终复用同一个确定性请求 ID；HTTP 202 最多再轮询两次。
- `memory_update` 的连接失败或超时返回 `AMBIGUOUS_WRITE`；只有带 mutation ID 的明确 HTTP 503 恢复响应最多重试一次。
- `memory_forget` 只在允许的条件下最多重试一次；404 仍返回 `NOT_FOUND`。
- `retry_after_seconds`、`request_id` 或 `mutation_id` 只在适用时出现。

## 测试

```sh
pnpm lint
pnpm build
pnpm test:unit
pnpm test:contract
pnpm test:integration
pnpm test
pnpm check
```

`pnpm test` 会构建项目并运行单元、HTTP 契约、STDIO 集成测试；在线测试默认跳过。`pnpm check` 还会执行 Biome 和 TypeScript 类型检查。

### 可选在线冒烟测试

在线测试会访问真实服务，创建随机的一次性 `MEM0_USER_ID` / `MEM0_AGENT_ID`
组合，依次执行 remember、search、get、update、reflect、recent 和 forget，并在
`finally` 中尽力清理所有已知 ID。只应对允许创建和删除测试数据的服务运行：

PowerShell：

```powershell
$env:MEM0_BASE_URL = "https://mem0.example.com"
$env:MEM0_API_KEY = "replace-with-your-secret"
pnpm test:live
```

macOS / Linux：

```sh
MEM0_BASE_URL="https://mem0.example.com" \
MEM0_API_KEY="replace-with-your-secret" \
pnpm test:live
```

该测试故意忽略任何生产身份变量并生成独立命名空间，但服务中断仍可能使清理失败；失败输出会明确报告未清理成功的数量。

## 上线与回滚

建议先运行全部本地测试，再运行一次在线冒烟测试，然后只在一个受信任项目中启用。
确认 7 个工具和作用域行为正常后，再为其他项目复用同一构建产物，但必须配置不同的身份对。

回滚只需要在 `.codex/config.toml` 中把该服务器设为 `enabled = false` 或删除对应配置，然后重启 Codex。适配器不保存任何本地状态；回滚不会删除已经写入 `mem-worker` 的记忆。

