# weread-dsh（微信读书 DSH 插件）

> WeRead notes, deeply wired into DeepSeek Harness & AI workflows. / 把微信读书笔记变成 DSH 与 AI 工作流的一等公民。

微信读书 DSH 插件（由 [weread-vscode 0.1.2](https://github.com/wangjianghu/VSCode-WeRead) VSIX 改造，MIT）。

功能：微信读书笔记同步、Markdown 导出、笔记搜索、阅读洞察、笔记漫游、多账号管理、官方 API Key 通道（v1.1）、「发现」页（书城搜索 / 为你推荐 / 官方阅读统计）、阅读窗口内「问 DSH」。

**它不只是「导出笔记」**：笔记落到本地 Markdown 后，插件通过 DSH 的插件机制把它们接进 AI 对话——模型每轮自动知道你在读什么，会话内可直接指挥同步/搜索/洞察，其他 Agent 宿主可经 MCP 复用同一份数据。见下文「AI 与 Agent 集成」「DSH 深度集成」。

## 截图 / Screenshots

| 书架：同步状态与每本书的划线、笔记数 | 书架（树状视图） |
|---|---|
| <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/bookshelf.webp" alt="书架" width="100%"> | <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/bookshelf-tree.png" alt="书架的树状视图" width="100%"> |

| 发现：书城搜索 | 笔记漫游 |
|---|---|
| <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/discover.png" alt="发现页的书城搜索" width="100%"> | <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/roaming.png" alt="笔记漫游" width="100%"> |

| 阅读窗口内「问 DSH」 | 设置：界面集成与近期阅读注入 |
|---|---|
| <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/ask-dsh.png" alt="阅读窗口与问 DSH" width="100%"> | <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/settings-integration.png" alt="界面集成设置卡" width="100%"> |

| 账号管理与官方 API Key 通道 | 导出笔记卡片图片 |
|---|---|
| <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/accounts.png" alt="账号管理" width="100%"> | <img src="https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/assets/screenshots/overview.png" alt="导出笔记卡片图片" width="100%"> |

## 功能总览

**笔记同步与导出**

- 一键同步全部笔记为 Markdown（与原 VSIX 逐字节兼容的格式），划线/想法/章节点评/整本书评全覆盖
- 真增量同步：书计数不变不重拉，30 天兜底全量核对；3 并发流水线 + 软取消
- 冲突合并保护：本地手编与远端更新合并不互删；服务端三计数对账发现漏采
- 多账号管理：账号隔离目录、秒级切换、独立登录态

**阅读分析**

- 阅读洞察：活跃天数/连续阅读/深读比/分类雷达/作者云/时间线，月报一键导出
- 笔记漫游：SM-2 间隔复习抽样 + 随机划线卡片，收藏/评分/过滤，会话持久化
- 笔记全文搜索：跨全部已同步书籍，带章节出处

**DSH 原生体验**

- 侧栏「微信读书」面板：书架 / 洞察 / 漫游 / 设置 四个页签（绑定官方 API Key 后多一个「发现」页签），全主题令牌适配明暗色
- 悬浮阅读入口：点书直接开独立单例阅读窗口（CDP 单例复用，多账号端口分区互不劫持）
- 侧栏 KPI 胶囊（近 30 天活跃天数/笔记数）、输入框下方漫游小卡（随机划线取材）
- 三通道登录：协议扫码 / 粘贴 Cookie / 官方 API Key；凭据镜像 macOS Keychain，文件 0600
- 阅读窗口内「问 DSH」：在书页里划选文字直接提问，消息自动带上这本书的本地笔记；这本书没同步过就先即时同步再问
- 登录态自愈：阅读窗口与登录弹窗的会话实时回流；窗口没开时后台静默续期，Cookie 过期有明确提示

## AI 与 Agent 集成

这个插件的核心价值主张：**笔记同步只是手段，让 AI 用上你的阅读资产才是目的**。

- **阅读上下文注入**：每次模型请求自动附带「用户近期阅读」动态 context（近 5 本书 + 最新划线，10 分钟缓存）。你不用贴任何内容，直接问「这本书里作者怎么看 X」「从我最近的划线里找写作素材」——AI 天然带着你的阅读现场。
- **Agent 工具 `weread`**：DSH 会话内模型可直接调用 11 个动作——`sync / status / books / search / notes / insights / roaming / ask / stats / store / recommend`；其中 `ask` 基于本地笔记检索作答（带编号出处、不编造材料之外的内容），`stats / store / recommend` 走官方网关（需绑定 API Key）；`books / search / notes / insights / roaming` 的结果渲染为可点卡片。说「同步一下微信读书，然后搜『认知负荷』的划线」，模型自己组合两步。
- **MCP server（跨宿主）**：`tools/mcp-server.mjs` 把插件 API 包装为 9 个标准 MCP 工具（5 只读 + 4 写路径），Claude / Cursor / 其他 MCP 宿主开箱即用，端点自动发现——不装 DSH 也能让别的 AI 用这份数据。
- **@选书 触发器**：输入 `@微信读书` 前缀即出书籍候选（DSH input trigger），把书递给 AI 不用离开输入框。
- **漫游小卡 × 写作流**：输入框下方常驻随机划线，配合写作场景「换一张→让 AI 展开」，形成取材-扩写的小循环。
- **官方 API Key 通道**：`wrk-` Key 绑定账号后启用官方网关，解锁想法/书评补采与同步对账（见下文专节）。
- **「问 DSH」带着笔记提问**：阅读窗口里选中即问时，按页面 URL 里的书 ID 精确匹配本地笔记库（取不到再按书名），默认把这本书的近期划线附进消息；本地没有这本书就即时同步进来（与全量同步同口径：没有任何划线/想法的书不导入）。

### 与 DSH / AI 能力的结合矩阵

| DSH / AI 能力 | 插件用法 |
| --- | --- |
| Context 注入（动态上下文） | 近期阅读 + 最新划线自动进每轮请求 |
| Agent 工具（function calling） | `weread` 11 动作，同步/检索/问答/洞察/书城全在会话内 |
| MCP 协议 | 9 工具包装，跨 Claude/Cursor 等宿主复用 |
| Input trigger | `@微信读书` 书籍候选直递输入框 |
| UI slots 注入 | 侧栏面板 / KPI 胶囊 / 漫游小卡三处原生入口 |
| 本地 Markdown 真源 | AI 生态通用格式：任何能读文件的工具/Agent 都能直接消费 |

## 架构

- **Host**：`index.js` + `lib/*.js` —— 登录（**三通道：协议扫码 / 粘贴 Cookie / 官方 API Key**，含 wr_skey 风控刷新与 Key 营救）、同步流水线（3 并发、增量判定、冲突合并、canonical 写盘、**想法/书评补采**、重复文件清理）、文件真源索引、洞察统计、漫游抽样、**官方三计数对账**、自动同步调度、官方网关客户端（`lib/gateway.js`，api_name 分发/skill_version 握手/upgrade_info 捕获）；`/weread/api/*` JSON API + Agent 工具 `weread`。
- **Client**：`client.js` —— 侧栏「微信读书」图标 + 主面板（书架 / 洞察 / 漫游 / 设置，绑定后加「发现」），全部 `--dsw-alias-*` 主题令牌；登录弹层三 tab；设置页含「官方通道（API Key）」卡片。
- **存储**：状态与凭据在 `~/.dsh/weread/`（secrets.json 仅本机 0600，API Key 另镜像 macOS Keychain 服务名 `dsh-weread-apikey`）；笔记真源在用户配置的输出目录（`accounts/<id>/` 账号隔离），Markdown 格式与原 VSIX 逐字节兼容。

## 与原 VSIX 的差异

- 不迁移 VSCode SecretStorage/globalState 旧数据（跨应用不可读）；首次使用直接登录即可。
- 目录选择改为手动输入绝对路径 + 后端校验（含 ENOENT 自动创建）。
- 漫游导图由浏览器 Canvas 生成后直接下载 PNG；洞察月报写入 `输出目录/阅读洞察报告/`。
- macOS 隐私设置深链未保留，权限错误以文案提示。

## 安装（五选一）

**方式一：开放插件市场（推荐）** —— 先把开放插件市场添加为索引源（只需一次）：DSH **插件 → 实验性插件 → 自定义插件市场**，在 **发现 → 添加索引源** 粘贴：

```
https://dshopen.org/index.json
```

之后在「发现」里搜 `weread-dsh` 安装。（需先启用实验性 **Custom plugin indexes** bundle）更省事的是装开放市场插件，之后在「插件 → 开放市场」标签里搜索安装，有新版本可一键更新：

```bash
dsh plugin --profile desktop add dsh-open-market
```

**Install via Open Plugin Market (recommended)** — add the market as an index source once: **Plugins → Experimental → Custom plugin markets → Discover → Add index source** with the URL above, then search `weread-dsh` in Discover. Or install the `dsh-open-market` plugin (command above) and install from its Open Market tab, with one-click updates.

**方式二：npm 安装**

```bash
dsh plugin --profile desktop add weread-dsh
```

**Install from npm** — published as [`weread-dsh`](https://www.npmjs.com/package/weread-dsh); replace the profile name as needed.

**方式三：直装（pin 到 v1.9.25 对应 tag）**

```bash
dsh plugin --profile desktop add "git+https://github.com/wangjianghu/weread-dsh.git#v1.9.26"
```

**Install pinned to a tag** — the command above pins the exact v1.9.26 release tag.

**方式四：自托管索引源（本仓库）** —— 在 DSH 的 **插件 → 发现 → 添加索引源** 粘贴本仓库自托管索引：

```
https://raw.githubusercontent.com/wangjianghu/weread-dsh/main/market/index.json
```

之后在发现页找到「微信读书笔记（weread-dsh）」点安装。（需先启用实验性 **Custom plugin indexes** bundle）

**Install via the self-hosted index** — DSH **Plugins → Discover → Add index source**, paste the self-hosted index URL above, then install *WeRead Notes (weread-dsh)* from the Discover list.

**方式五：本地目录安装** —— DSH 插件页 **Add plugin** 选择本仓库目录（开发模式）。

**Install from a local directory** — **Plugins → Add plugin** with this repository directory (development mode).

## 使用

1. DSH 安装本 bundle，侧栏点「微信读书」。
2. 设置 tab 配置笔记存储路径（绝对路径，自动校验）。
3. 登录（三选一：扫码 / 粘贴 wr_vid+wr_skey / 官方 API Key）→ 同步。
4. Agent 可用 `weread` 工具：sync / status / books / search / notes / insights / roaming / ask / stats / store / recommend。

## 官方 API Key 通道（v1.1）

在[官方页面](https://weread.qq.com/r/weread-skills)登录微信读书后复制 `wrk-` 开头的 API Key，粘进登录弹层第三 tab 即可：

- **已登录（扫码/Cookie）时绑定当前账号**（推荐）：不动账号目录与多账号模型；cookie 失效但 Key 有效时不误登出（Key 营救）。
- **未登录时独立登录**：官方网关暂无身份回显接口，账号 ID 由 notebooks 签名哈希生成（确定性）。
- Key 在场时自动启用：**想法/书评补采**（整本书评、章节点评进 Markdown——此前只有划线）、**同步对账**（服务端三计数 vs 本地导出条数，差异即提示可能漏采）、设置页「官方通道」卡片的连通性测试与解绑。
- 绑定后另解锁：「发现」页签（书城搜索 / 为你推荐）、官方阅读统计、精确阅读进度与热门划线；未绑定时「发现」页签不显示。
- 同步数据源：绑定 Key 后划线走官方网关优先（`/book/bookmarklist`），失败回落 Cookie 通道；未绑定时走 Cookie 通道。
- **官方 Skill 一键升级（v1.9.19）**：微信读书官方发布新版接口说明后，设置页显示一行提示，点「升级 Skill」即可——从官方 CDN 下载说明包、只读出其中的版本号、切换后续请求携带的 `skill_version`，并用新版本号做一次连通性验证，失败自动回滚。插件内置的版本自 v1.9.21 起为 1.0.6。

## DSH 深度集成

### 面向使用者的原生体验

- **工具卡片**：会话中 `weread` 工具调用渲染为卡片（action + 结果摘要）。
- **侧栏 KPI**：侧栏底部显示近 30 天「活跃天数/笔记数」胶囊，点击进入面板。
- **漫游小卡**：输入框下方常驻一条随机划线（🔄 换一张），适合写作间隙取材。
- **行内配置**：插件管理页微信读书行可直接配置（`plugins.row.config`）。
- **凭据安全**：macOS 下 cookie 与 API Key 分别镜像 Keychain（服务名 `dsh-weread` / `dsh-weread-apikey`），文件仅作回退。

### 面向插件开发者：本插件怎么嫁接 DSH（可作 DSH 插件开发参考）

DSH 插件 = **一个 cordis bundle**（`package.json` 的 `dsh` 字段声明）+ **Server/Client 两半**：

- **声明**：`dsh.bundle.patch` 指向插入条目（id: weread）；`dsh.client` 声明 web 平台客户端与 inject 的宿主 UI 包（sidebar/workspace/input-trigger/locale 等）。
- **Server 半**（`index.js`）：`ctx.webServer` 挂 `/weread/api/*` 路由与 `/weread/ws` WebSocket 升级（实时总线）；`ctx.tools.register` 注册 Agent 工具 `weread`（标准 JSON Schema parameters）；`ctx.effect` 注册生命周期清理（定时器/监听器随宿主卸载释放）。
- **Client 半**（`client.js`，由 `parts/*.js` 构建）：经宿主 `window.__ModuleLoader__.load` 装载，`ctx.slots.inject('sidebar.panellist' | 'main' | ...)` 注册侧栏图标与主面板；样式全走 `--dsw-alias-*` 主题令牌，明暗色自动适配。
- **上下文**：注册 context provider，把「近期阅读」注入每轮模型请求（这是 AI 结合的最短路径）。
- **安装形态**：本地开发用 profile 依赖 `link:` 直连源码目录；分发包以 bundle 名（如 `@local/dsh-weread`）注册进 `dsh.profile.bundles`。

## 最近更新 / What's new（v1.9.14 → v1.9.26）

- **新版 DSH 面板加载失败修复（v1.9.26）**：DSH 0.3.0-rc.2 起，面板提示「加载失败：authentication required」——宿主已对请求做完准入，插件却又向宿主要了一次并被拒。现在宿主以 owner 身份准入的请求直接放行；形状不符的准入结果不采信，退回原有的 Bearer / 准入判定。被拒时错误文本带原因，面板直接可见。 / **Panel load-failure fix on newer DSH (v1.9.26)**: from DSH 0.3.0-rc.2 the panel showed "load failed: authentication required" — the host had already admitted the request, and the plugin asked for admission again and was refused. A request the host admits as owner now passes; a malformed admission result is not trusted and falls back to the existing Bearer / admission check. A rejection now names its reason in the panel.
- **复习评分修复（v1.9.25）**：在「今日复习」里给卡片评分后的自动翻页，不再被记成「跳过」；同一张卡同一天只记一次评分，迟到的评分（已经翻到下一张才返回）不会再记到下一张头上，界面会提示「已翻到别的卡片，这次评分没有记录」。评分进行中按钮置灰，按住 Space / X 不连发。 / **Review-rating fix (v1.9.25)**: the auto-advance after rating a card in Today's Review is no longer counted as "skipped"; a card takes one rating per day, and a late rating that lands after you have moved on no longer lands on the next card (a notice says the rating was not recorded). Buttons are disabled while a rating is in flight, and holding Space / X no longer fires repeatedly.
- **测试不再触碰真实钥匙串（v1.9.25）**：在 macOS 上跑 `npm test` 不再调用系统 `security` 命令，测试凭据不会镜像进登录钥匙串；套件里加了一道断言守住这一点。 / **Tests no longer touch the real Keychain (v1.9.25)**: on macOS, `npm test` no longer calls the system `security` command, so test cookies are never mirrored into your login Keychain; an assertion keeps it that way.
- **设置页脚注：GitHub 链接与 Star 引导（v1.9.24）**：设置页最底部固定一行「版本 · GitHub · ★ 觉得好用？点个 Star」，不滚动也能看到；链接在浏览器里打开仓库页。 / **Settings footer with a GitHub link and a Star prompt (v1.9.24)**: the settings page ends with one pinned line — version · GitHub · ★ — visible without scrolling; the link opens the repository in the browser.
- **笔记翻倍修复（v1.9.20）**：锚点功能上线前建好的笔记库，每条笔记会被存成两份（本地条数 = 2×服务端）；下一轮同步自动清理，对账提示区分「本地偏多」与「可能漏采」。 / **Duplicated-notes fix (v1.9.20)**: libraries created before note anchors stored every note twice (local = 2× server); the next sync cleans them up, and the reconcile hint now tells "local higher" from "possibly missing".
- **「问 DSH」按书 ID 命中 + 即时同步（v1.9.19）**：见上文「AI 与 Agent 集成」。 / **Ask DSH matches by book ID and imports on demand (v1.9.19)**: see "AI 与 Agent 集成" above.
- **官方 Skill 一键升级（v1.9.19 / v1.9.21）**：见上文「官方 API Key 通道」。 / **One-click official Skill upgrade (v1.9.19 / v1.9.21)**: see "官方 API Key 通道" above.
- **阅读窗口稳定性（v1.9.14–v1.9.18）**：登录态在窗口与弹窗之间实时回流、后台静默续期；重开窗口还原上次的位置大小；日志一键复制、会话快照恢复。 / **Reader-window stability (v1.9.14–v1.9.18)**: login state flows between the window and the login modal in real time, with silent background renewal; a reopened window restores its last geometry; one-click log copy and session-snapshot recovery.
- **设置页（v1.9.22）**：「保存并应用」按钮贴齐右边缘。 / **Settings (v1.9.22)**: the Save & Apply button is flush with the right edge.

## 互操作（E）

`/weread/api/*` 为自描述 JSON API（`GET /weread/api/openapi.json` 查看端点清单）。其他 Agent 应用/MCP server 可直接包装该 API 实现跨端笔记检索，例如：

```bash
curl -s http://127.0.0.1:<port>/weread/api/notes/search?q=认知 | jq '.items[0]'
```

Agent 工具 `weread` 动作（11 个）：`sync / status / books / search / notes / insights / roaming / ask / stats / store / recommend`。

### MCP server（其他 Agent 宿主接入）

`tools/mcp-server.mjs` 把上述 API 包装为标准 MCP 工具（stdio；5 只读 + 4 写路径）：只读 `weread_search` / `weread_books` / `weread_notes` / `weread_insights` / `weread_status`；写路径 `weread_sync`（触发真实同步）/ `weread_roaming_card` / `weread_roaming_action`（推进漫游会话：换卡/收藏/复习评分）/ `weread_roaming_filter`（漫游池过滤——作用于面板共享会话）。端点自动发现：插件在收到首个面板请求时把 base URL 写入 `~/.dsh/weread/endpoint.json`；也可用 `--url` 或环境变量 `WEREAD_DSH_URL` 指定。

Claude Code 配置样例（`~/Library/Application Support/Claude/claude_desktop_config.json` 或对应 MCP 配置）：

```json
{
  "mcpServers": {
    "weread": {
      "command": "node",
      "args": ["<仓库路径>/tools/mcp-server.mjs"]
    }
  }
}
```

自测：`npm run mcp -- --selftest`（`npm test` 已包含）。

## 开发与测试

- **client.js 是构建产物**：业务代码在 `parts/*.js`（00-head → 90-tail 顺序拼接）。改 parts 后必须 `npm run build` 重建，**不要直接改 client.js**；`npm run check` 可校验产物与 parts 是否一致。
- **测试**：`npm install && npm test` 串跑——`build.mjs --check`（parts→client.js 一致性）、`node --test test/`（单元测试 286 例：markdown/store/analytics/zip/sync/api/auth/gateway/wsbus/refresh/skillupgrade/callerauth/authtoken/roaming，零新依赖）、`smoke.mjs`（后端 609 断言，fake ctx 不触网，也不触碰真实钥匙串：没有自带假钥匙串的用例在 macOS 上一律注入「空钥匙串」，收尾断言全程没有调用 `/usr/bin/security`）、`rmsmoke.mjs`（组件渲染 + 文案/i18n 断言，60 项）、`tools/react-mount-test.mjs`（真实 React 挂载 App/dock/侧栏 + @选书形状守卫，防面板空白类回归，27 项）、`tools/mcp-server.mjs --selftest`（MCP 全链路含异常路径，12 项）。另有 `tools/layout-repro.mjs --assert`（真实渲染设置页 + 无头 Chrome 量坐标，断言保存条对齐；依赖本机 Chrome，不进 `npm test`）。每次改动后必跑。
- **版本记录**：见 [CHANGELOG.md](CHANGELOG.md)。

## 发版流程

开发在带完整提交历史的本地仓库进行；对外发布走这个 GitHub 镜像，每次发布四件事一一对应——**版本号、CHANGELOG、git tag、npm 版本**：

1. **先清理再同步**：对将要公开的文件做全量扫描——用户名、绝对路径、真实账号、凭据、真实书名与公众号名，命中即替换成泛指。只同步代码、测试、README、CHANGELOG、LICENSE、CI 与市场索引；分析、设计、审查类文档只留本地。
2. **每次推送合并为一条提交**：GitHub 上只保留与发布次数对应的提交记录，并打 `v<版本号>` tag、建中英双语 Release；CI（构建一致性 + 全部测试）必须通过。
3. **`npm publish`**（包名 `weread-dsh`）：市场索引的版本来源都指向它。
4. **更新收录**：仓库内自托管市场索引 `market/index.json`、dshopen.org、Awesome DSH Plugin（同时是 dsh-market 的目录来源）。

**Release process** — development happens in a local repo with full history; publishing goes through this GitHub mirror. Version, CHANGELOG, git tag and the npm release always match: scan for personal data before syncing anything (code, tests, README, CHANGELOG, LICENSE, CI and the market index only — analysis/design/review docs stay local), squash each push into a single commit with a `v<version>` tag and a bilingual Release, `npm publish` as `weread-dsh`, then refresh the market listings.

## 安全模型

- **面板加载失败修复（v1.9.12）**：v1.9.11 的认证代码直接读取宿主 `connection` 服务触发框架守卫异常，浏览器面板全量 500；现改为动态注入捕获，桌面/headless 两种宿主形态均正常（163 例单测回归覆盖）。 / **Panel load-failure fix (v1.9.12)**: v1.9.11 auth code read the host `connection` service directly and tripped the framework guard, 500-ing every panel request; now captured via dynamic injection — both desktop and headless hosts work (covered by 163 unit tests).
- **准入语义修正（v1.9.13，dshopen #522 复审）**：宿主 `admit` 拒绝时返回 `rejection` 对象而非抛异常，现仅在明确准入（`peer`）时放行，杜绝把拒绝误判为通过。 / **Admission semantics fix (v1.9.13, dshopen #522 re-review)**: host `admit` signals denial by returning a `rejection` object, not by throwing; requests now pass only on explicit admission (`peer`), never mistaking denial for success.
- **宿主调用方认证（v1.9.11）**：`/weread/*` 全部 HTTP 路由与 WS 升级须持有其一凭据——宿主签名 cookie（`ctx.connection.admit`，DSH 页面同源请求自动携带）或插件自签 Bearer token（随 `endpoint.json` 分发给 MCP 等本地工具，timing-safe 比较）。本机其他进程无法再匿名读取完整 API Key 或私人笔记；宿主无 `connection` 服务（headless 组合）且无 Bearer 时拒绝服务（fail-closed）。
- 本插件在本机开启仅 loopback（127.0.0.1/localhost/::1，可带端口）的 HTTP/WS 服务；带 Origin 的浏览器请求要求 Origin host 与 Host 一致且为 loopback（防 DNS rebinding），无 Origin 的本地工具凭 loopback Host 放行。
- 微信读书凭据（cookie / API Key）只存本机 `~/.dsh/weread`（secrets 文件 0600 权限位），不经任何第三方服务；登录二维码本地生成。
- 单例阅读窗口使用 CDP 调试端口（仅 127.0.0.1，窗口存活期间存在）。这是 Chrome CDP 的固有暴露面：存活期间本机任意进程可经调试端口读取页面会话。介意者可在设置中开启「关窗即退出」缩小存活期。
- 卸载清理为销毁性操作，API 层要求显式 `confirm: true`。

## 许可证

[GPL-3.0](LICENSE)。本项目由 weread-vscode 0.1.2（VSIX）改造而来，衍生作品同样以 GPL-3.0 发布。
