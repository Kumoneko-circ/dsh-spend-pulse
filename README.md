# dsh-spend-pulse

把 DeepSeek Harness（DSH）里的余额、今日消耗、每轮 Token 用量和估算费用放在顺手的位置。

> **第三方插件声明**：本项目是独立开发、公开发布的第三方开源插件，**不是 DeepSeek 官方插件**，也不代表或受 DeepSeek 认可、认证或赞助。DeepSeek、DeepSeek Harness 及相关名称为其各自权利人的商标或产品名称。插件按 MIT License 提供，不提供任何形式的账单准确性或适用性保证。

当前版本：`0.1.2` · 许可证：[MIT](LICENSE) · npm 包名：`dsh-spend-pulse`

## 功能与界面效果

- **侧边栏余额行**：显示在侧边栏底部 **设置** 上方。宽侧边栏中显示「余额」与 DeepSeek 钱包余额，并在下方显示「今日消耗」；有赠金钱包时也会显示赠金。点击余额可立即刷新；平时每 60 秒、窗口重新获得焦点及每轮结束后也会自动刷新。侧边栏收起为图标栏时，变成一个 `¥` 按钮，悬浮提示中包含余额与今日消耗。
- **会话行金额**：在侧边栏每个会话条目的右侧显示该会话的累计估算费用；悬浮提示还会给出该会话今日的金额。与 DSH 其他行装饰一样，在行被悬浮或菜单打开时会隐藏。
- **每轮消耗行**：每条已完成的助手回复末尾追加本轮费用、输入、缓存命中、输出 Token，以及截至本轮的会话累计费用。例如：

  ```text
  本轮消耗 ¥0.0042 · 输入 1.2k · 缓存 3.4k · 输出 512 · 会话累计 ¥0.12
  ```

  英文界面为 `Turn ¥0.0042 · In 1.2k · Cache 3.4k · Out 512 · Session ¥0.12`。会话累计是**截至该轮**的累计：第 1 轮只含第 1 轮，第 2 轮含第 1–2 轮，并非始终显示整个对话的最终总额。

> 以上为界面效果的文字说明，金额与 Token 数是格式示例，不是你的实际账单。本项目当前未附产品截图。没有费用数据时，会话行金额和每轮消耗行不会显示空占位；未登录 DeepSeek 时余额行会明确显示「未登录 / Signed out」。

## 支持环境与依赖

- **DSH 版本**：`package.json` 的 `engines.dsh` 为 `^0.4.0-rc.2`。`0.1.2` 已在 **DSH 0.4.0-rc.2** 上实际安装并加载验证；其他版本未逐一测试，DSH 仍处于快速迭代期，预发布版本尤其可能发生接口变化。
- **技术形态**：纯 JavaScript，Host 端 `index.js`，Client 端 `client.js`（`platform: "web"`），无构建步骤，无第三方运行时依赖。
- **DeepSeek 账号**：余额依赖 DSH 中已经存在的 DeepSeek 登录及 DSH 的账户服务 `remote:account`（必要时回退到 `ctx.remote.account`）。插件不会要求你在本项目里填写账号、密码、API Key 或 npm 凭据。未登录时余额显示未登录，但基于会话日志的费用估算仍可工作。
- 安装或更新 npm 包时需要联网。费用数据来自 DSH 会话日志里 provider 上报的 Token 用量。

## 安装

在已经安装 **DSH 0.4.0-rc.2** 的电脑上，用 DSH 自带的插件管理命令从 npm 安装到指定 profile：

```powershell
dsh plugin --profile spend-pulse-web add dsh-spend-pulse@0.1.2
```

- `spend-pulse-web` 是验证时使用的全新隔离 Web profile 示例名称，不是必须照抄的名字。桌面端可将 profile 换成你实际使用的配置（本机桌面端为 `desktop`）；**请只对自己的目标 profile 执行**。不确定 profile 名时，可在 DSH 的插件页面安装或查看当前配置。
- 安装器会把包装入该 profile 的 `node_modules`，并把 `dsh-spend-pulse` 加入启用的 `dsh.profile.bundles`。安装后启动或重新打开 DSH；验证时是安装后启动一个全新 profile，未测试运行中的热更新。
- 在 DSH 0.4.0-rc.2 隔离 Web profile 的安装验证中，安装器能识别并自动启用本包，`listBundles` 返回 `enabled: true`、`installed: true` 且没有错误；Host 行 `include:spend-pulse` 的运行时 `fiberPhase` 为 `active`；`sidebar.footer.action`（余额行）、`sidebar.session.row.trailing`（会话行金额）、`conversation.chat.turnTail`（每轮消耗）三个客户端挂载点均处于 active。隔离 profile 未登录 DeepSeek，因此余额行实际渲染为「未登录」，今日消耗显示 `¥0`；真实余额数值和正数费用在真实会话中的显示未在该隔离账号中验证。
- `0.1.2` 已在本地桌面 profile 的 DSH 0.4.0-rc.2 上重载验证：Host 行 `include:spend-pulse` 为 active，余额行挂载点 `spend-pulse-balance` 为 active。该版本相对 `0.1.1` 只改动 Host 端内置日历和投影状态版本，客户端代码未变。
- 若安装时出现 `incompatible-version`，说明当前 DSH 与包声明的版本不匹配。请升级 DSH 或等待插件发布兼容版本，**不要使用版本豁免代替兼容性修复**。

也可以从本仓库源码构建 npm tarball 后安装，但在本机 PowerShell 中，DSH 0.4.0-rc.2 实际执行通过的安装器命令就是上面的 `dsh plugin ... add` 形式。不要手工修改 DSH 安装目录。

## 配置

默认值可直接使用。如需覆盖，请编辑**目标 profile 目录**里的 `cordis.patch.yml`（不是本仓库里的同名 bundle 文件，也不是 DSH 安装目录）。在插件管理器中修改配置前请确认目标 profile；改错 profile 不会影响其他 profile，但会影响该 profile 的所有会话。

匹配行 `id: spend-pulse` 的配置覆盖会替换整份插件配置，因此请保留仍想使用的字段，其余字段回退到默认值或默认价目。

```yaml
- id: spend-pulse
  name: dsh-spend-pulse
  config:
    currency: '¥'
    peakMultiplier: 2
    peakWindows: [[9, 12], [14, 18]]
    peakWeekdaysOnly: true
    summaryDays: 7
    fallbackPrice: { cacheHit: 0.5, cacheMiss: 2, output: 8 }
    modelPrices:
      flash: { cacheHit: 0.02, cacheMiss: 1, output: 4 }
      'v4-pro': { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 }
    exactProviders: ['deepseek-official']
    exactModels: ['flash', 'v4-pro']
    holidays: ['2028-01-01']
```

- `currency` 只影响费用金额的显示符号；默认费用按人民币（CNY）价目计算。余额按 DSH 返回的钱包自身币种显示。
- `peakMultiplier`、`peakWindows`、`peakWeekdaysOnly` 控制峰时加价。默认高峰为北京时间（UTC+8）周一至周五 `09:00–12:00`、`14:00–18:00`，周末和内置中国法定节假日为低谷。
- `summaryDays` 控制每个会话摘要保留多少天的每日费用，取值会限制在 1–60。
- `modelPrices` 的键按小写子串匹配模型 ID，**先声明的键优先**；每个价格项可以只写部分字段，缺少的字段继承 `fallbackPrice`。默认匹配顺序是 `v4-pro`、`flash`、`chat`、`reasoner`，都不匹配时用 `fallbackPrice`。
- `exactProviders` / `exactModels` 决定哪些线路可以去掉 `≈`。`holidays` 用于补充内置日历未覆盖的节假日日期（`YYYY-MM-DD`）。上面 YAML 里的 `holidays: ['2028-01-01']` 只是配置格式示例，不是 2028 年放假安排；2028 年官方安排公布前不要把它当作真实日期。
- 自定义 `modelPrices` 后，计算结果不再等同于内置官方价目；如果只是自定价格，建议同步调整 `exactModels`（例如设为空），让界面保留 `≈`。
- 修改配置后如未生效，请重启 DSH；不同 profile 的 HMR/重载行为可能不同，本版本未对热更新作兼容性承诺。

## 费用口径与限制

### 余额

余额来自 DSH 的 DeepSeek 账户接口，是钱包侧数据；插件只用它显示余额/赠金，不用钱包差值反推每轮费用。网络失败、DSH 账户服务未挂载或接口不兼容时显示「不可用 / 未登录」，不会编造余额。余额读取受 DSH 自身登录、网络和账户接口行为约束；余额可能按平台批处理延迟更新，不应当作实时逐 token 扣款流水。

### 费用估算

Host 端从持久化的会话事件中汇总 provider 上报的 Token，形成两个投影：打开的会话用 `spendPulse` 提供逐轮用量、费用、规则覆盖标志及截至该轮的累计；在每个列出的会话摘要中用 `spendTotals` 提供会话累计、Token 汇总、每日费用及每日规则覆盖标志。每轮费用按事件自己的时间、provider、model 和峰谷档分桶计算：

```text
(cacheRead × cacheHit + (uncachedInput + cacheWrite) × cacheMiss + output × outputPrice) / 1,000,000
× (peak ? peakMultiplier : 1)
```

内置默认价目（CNY / 每 100 万 Token，低谷价，未计峰时倍数）：

| 模型 ID 匹配 | 缓存命中 | 缓存未命中 | 输出 |
| --- | ---: | ---: | ---: |
| `v4-pro` | 0.15 | 4.5 | 13.5 |
| `flash` | 0.02 | 1 | 4 |
| `chat` | 0.5 | 2 | 8 |
| `reasoner` | 0.5 | 2 | 8 |
| 未匹配时的回退 | 0.5 | 2 | 8 |

`cacheWrite` 按缓存未命中价计。模型与 provider 取自会话日志中的请求头/请求上下文；内置规则及节假日日历是随版本发布的快照，**不保证始终与 DeepSeek 最新官方公告一致**。

**估算不等同于账单，也不是官方扣款凭证。** 为了表达规则覆盖情况，插件在「provider、模型、峰谷规则、内置节假日年份都被内置规则覆盖」时去掉 `≈`（内部称为 `exact` 规则覆盖），否则保留 `≈`。去掉 `≈` **不代表 DeepSeek 已确认该金额一定等于最终扣款**。实际账单可能受以下因素影响：DeepSeek 调价、峰谷时段或节假日政策变化、促销/折扣/优惠券/免费额度、赠送余额、税费、计费取整、其他计费项，以及 provider 上报 Token 的口径。插件没有对这些因素建模。

其他限制：

- 默认内置中国法定节假日日历覆盖 **2025–2027 年**，其中 2027 年按《国务院办公厅关于2027年部分节假日安排的通知》（国办发明电〔2026〕10号）录入。其他年份的轮次即使线路受支持也保留 `≈`，直到通过 `holidays` 补充该年度的放假日（内置日历不会自动更新）。2028 年起的费用默认属于估算。
- 每轮累计只统计会话日志里已有对应投影数据的 Assistant 结算/用量事件；在插件安装之前的历史事件没有 `spendTotals` 投影。插件关闭或卸载时，其注册的投影和界面一并移除，不维护独立账本。
- 「今日消耗」只汇总**当前侧边栏列出的会话**的 `spendTotals`，不包含已归档或不再列出的会话。已关闭且已有投影检查点的会话可以贡献其缓存值；安装插件后还没产生新轮次或新检查点的旧会话，在下次活动前可能显示为 `0`，这是已知的覆盖缺口。
- 费用估算用的是 DSH 本地会话日志中的 provider 上报值，不通过读取钱包扣款差额来校准；日志缺失、不完整或 provider/model 未知时会走回退价并保留 `≈`。余额与费用由不同来源计算，两者不必恰好相抵。
- 插件自身没有额外的遥测、广告或第三方数据上传；余额调用通过 DSH 已有账户服务完成，数据仍受你安装的 DSH 版本及其隐私设置约束。

## 卸载

在本机 DSH 0.4.0-rc.2 的临时隔离 profile 上实际执行通过的命令：

```powershell
dsh plugin --profile spend-pulse-smoke remove dsh-spend-pulse
```

将 `spend-pulse-smoke` 换成你实际安装过插件的 profile。该命令会移除依赖并取消 bundle 选择。也可以在 DSH 的插件页面关闭或移除该插件（具体按钮名称以所装 DSH 版本为准）；只关闭（禁用）也会卸载其 Host 投影和三个客户端界面挂载点，但保留已安装的包。随后重新打开 DSH。卸载不会删除你的 DeepSeek 账号、会话或 DSH 配置。

## 文件

- `index.js` — Host 端：会话投影、单价、峰谷与节假日处理。
- `client.js` — Client 端：余额行、会话行金额、每轮消耗行、双语文案与样式。
- `cordis.patch.yml` — 向 profile 插入 `spend-pulse` Host 行的 bundle 补丁。
- `locale/en.json`、`locale/zh.json` — 插件管理页的英文、中文标题和描述。
- `icon.svg` — 插件图标。
- `package.json`、`README.md`、`LICENSE` — 包清单、说明和 MIT 许可证。

## 开发检查

无需安装依赖或构建。发布前在本目录可运行：

```powershell
node --check index.js
node --check client.js
node -e "JSON.parse(require('fs').readFileSync('package.json','utf8')); console.log('package.json OK')"
npm test
npm pack --dry-run
```

npm 发布物由 `files` 白名单控制，只包含运行所需源码、bundle 补丁、双语 locale、图标、说明、许可证与包清单；不会包含 `node_modules`、`.npmrc`、`.env`、本地凭据、配置文件或测试 tarball。

## 许可证

[MIT](LICENSE) © 2027 Kumoneko-circ。第三方插件，非 DeepSeek 官方产品。
