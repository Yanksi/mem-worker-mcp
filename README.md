# Project-scoped Mem0 MCP

这是一个面向 Codex 的本地 STDIO MCP 适配器。它把现有的自托管
`mem-worker` HTTP 服务暴露为固定项目作用域的长期记忆。默认从当前仓库的
GitHub `origin` 自动生成不可逆的项目身份，因此同一仓库在不同目录、worktree
或机器上共享记忆，同时不同 fork 保持隔离。它不在本地保存、缓存或采集完整对话。

版本 1 只提供 7 个工具，不提供 MCP resources 或 prompts：

| 工具 | 用途 |
| --- | --- |
| `memory_search` | 当历史决策、约束、纠正、偏好、坑点或工作流可能影响当前任务时主动语义检索 |
| `memory_reflect` | 语义检索不足时，基于图证据回答关系或多跳问题 |
| `memory_remember` | 主动保存已验证、持久、非显然且重新发现成本较高的知识 |
| `memory_get` | 需要完整精确记录时按不透明 ID 读取一条记忆 |
| `memory_recent` | 没有合适检索词时读取最近的有界连续性窗口，不代表完整历史 |
| `memory_update` | 已知事实、决策、约束或工作流被纠正或取代时修订现有记忆 |
| `memory_forget` | 用户以普通语言清晰表达删除或遗忘意图时删除一条记忆 |

模型应根据语义需要主动选择全部 7 个操作，无需用户说出工具名或每次明确说“记住”。
这不是机械地为每个任务调用 memory：不保存临时任务状态、通用知识、推测、凭证、日志、
完整对话或复制的工具输出。服务端负责语义去重，所以 `memory_remember` 前不应仅为查重而搜索。
`memory_forget` 始终要求清晰的用户删除意图，不能因为模型认为记录过时、重复或价值较低而删除。

## 前置条件

- Node.js 22 或更高版本
- pnpm
- 一个符合本项目 HTTP 契约的自托管 `mem-worker`
- 可访问该服务的 API key
- 自动模式需要 Git 和一个指向 GitHub 的 `origin` remote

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
| `MEM0_USER_ID` | 否 | 显式回退模式的固定项目级用户身份；若设置，必须同时设置 `MEM0_AGENT_ID` |
| `MEM0_AGENT_ID` | 否 | 显式回退模式的固定项目级代理身份；若设置，必须同时设置 `MEM0_USER_ID` |

两个身份变量都不设置时为自动模式。适配器在启动时读取当前工作目录所属仓库的
`origin`，把 SSH、HTTPS、`git://` 等 GitHub URL 规范化为小写的
`github.com/<owner>/<repo>`，再用 SHA-256 和 base64url 生成固定长度、不可逆的
`user_id` 与 `agent_id`。原始 remote、仓库名、路径和凭证都不会发送给服务端。

- 同一个 `origin` 在不同机器、目录、子目录和 worktree 中得到相同身份。
- fork 使用自己的 `origin`，因此不会和上游仓库共享记忆。
- 仓库转移或重命名会改变规范化 `origin`，从而得到一套新身份。
- 非 Git 仓库、缺少 `origin` 或非 GitHub remote 会在 MCP 启动阶段 fail closed。

如需兼容非 GitHub 项目，可以同时设置两个身份变量进入显式回退模式。只设置其中一个会被拒绝。
显式身份必须是项目专属、稳定、非空且不包含凭证。推荐格式：

```text
<owner>:project:<stable-project-slug>
codex:project:<stable-project-slug>
```

不要让两个项目共享显式 `MEM0_USER_ID`。模型不能通过任何工具参数覆盖自动或显式身份。

[`.env.example`](./.env.example) 只展示非秘密配置。服务不会自动加载 `.env`；生产密钥应由启动 Codex 的宿主环境提供。

## Codex 全局配置

先在启动 Codex 的宿主环境中设置密钥。例如当前 PowerShell 会话：

```powershell
$env:MEM0_API_KEY = "replace-with-your-secret"
```

然后在用户级 `~/.codex/config.toml` 中加入。不要设置 `cwd`、`MEM0_USER_ID` 或
`MEM0_AGENT_ID`，否则会破坏从当前项目自动识别 GitHub `origin` 的行为：

```toml
[mcp_servers.mem0_project_memory]
command = "node"
args = ["C:/path/to/mem0-mcp/dist/index.js"]
env = { MEM0_BASE_URL = "https://mem0.example.com" }
env_vars = ["MEM0_API_KEY"]
enabled = true
required = false
startup_timeout_sec = 10
tool_timeout_sec = 120
```

`env_vars` 会从 Codex 宿主进程转发密钥。不要把 `MEM0_API_KEY` 放入 `env`
内联表。全局配置必须使用 `required = false`：这样非 Git、没有 GitHub `origin` 或临时目录中的
Codex 任务仍可正常启动，只是该 MCP 在这些任务中不可用。删除工具仍只应在用户明确表达删除意图时使用。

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
服务器列表中确认 `mem0_project_memory` 已启用，并且只显示上述 7 个工具。

若不希望全局启用，也可以把相同配置放到受信任项目的 `.codex/config.toml`。
显式回退模式则在该 MCP 表的 `env` 中同时加入 `MEM0_USER_ID` 和 `MEM0_AGENT_ID`。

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

建议先运行完整的 `pnpm check`，再运行一次在线冒烟测试。全局安装只需复用同一构建产物；
自动模式会按每个 GitHub `origin` 隔离身份，无需手工维护身份对。

回滚只需要在 `~/.codex/config.toml` 中把该服务器设为 `enabled = false` 或删除对应配置，然后重启 Codex。适配器不保存任何本地状态；回滚不会删除已经写入 `mem-worker` 的记忆。
