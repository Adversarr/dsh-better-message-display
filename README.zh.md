<div align="center">
  <h1>Better Message Display · 消息显示增强</h1>
  <p><a href="README.md">English</a> | 中文</p>
  <p><strong>在 DeepSeek Harness Web 对话中查看图表、运行交互示例、审查代码。</strong></p>
  <p>
    <a href="#-核心功能">核心功能</a> ·
    <a href="#-安装">安装</a> ·
    <a href="https://www.npmjs.com/package/dsh-better-message-display">npm</a> ·
    <a href="#-快速上手">快速上手</a> ·
    <a href="#-设置">设置</a> ·
    <a href="examples/README.md">示例集（英文）</a> ·
    <a href="docs/dsh-integration.md">兼容性（英文）</a>
  </p>
  <a href="examples/demos/optimizer.md"><img src="docs/images/optimizer.png" alt="DSH 左侧解释梯度下降，右侧可调节学习率并逐步查看迭代结果" width="100%" /></a>
  <br />
  <sub>在侧栏调节学习率，逐步观察迭代过程，同时对照左侧的解释。</sub>
</div>

## ✨ 核心功能

这款独立的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件为助手回复增加了[七种 Markdown 区块](docs/components.md)。DSH 会保留原始 Markdown，停用插件后仍可阅读对话。

### 行情图表与个人财务

<table>
  <tr>
    <th width="50%">📈 移动平均线</th>
    <th width="50%">💰 个人现金流</th>
  </tr>
  <tr>
    <td><a href="examples/demos/markets.md"><img src="docs/images/markets.png" width="100%" alt="虚构股票的价格、两条移动平均线和时间范围滑块" /></a></td>
    <td><a href="examples/demos/personal-finance.md"><img src="docs/images/finance.png" width="100%" alt="四月现金流量表、支出构成和可调节的弹性支出滑块" /></a></td>
  </tr>
  <tr>
    <td><strong>放大反弹区间</strong>，隐藏价格线，看看两条均线何时交叉。</td>
    <td><strong>调节弹性支出</strong>，对照月度报表查看储蓄率的变化。</td>
  </tr>
</table>

### 交互模型

<table>
  <tr>
    <th width="50%">📐 梯度下降</th>
    <th width="50%">⚙️ 帕累托前沿</th>
  </tr>
  <tr>
    <td><a href="examples/demos/optimizer.md"><img src="docs/images/optimizer-sidebar.png" width="100%" alt="侧栏中，学习率为 2.10 时梯度下降的迭代轨迹逐渐发散" /></a></td>
    <td><a href="examples/demos/pareto.md"><img src="docs/images/pareto.png" width="100%" alt="不同缓存方案的每小时成本与延迟，以及可拖动的预算上限" /></a></td>
  </tr>
  <tr>
    <td><strong>逐步迭代</strong>，从 <strong>Zigzag</strong> 切换到 <strong>Diverge</strong>，观察来回振荡何时开始发散。</td>
    <td><strong>设置预算</strong>或选择前沿上的方案，看看再升一级能减少多少延迟。</td>
  </tr>
</table>

### 逻辑论证与代码审查

<table>
  <tr>
    <th width="50%">🕰️ 停摆的时钟</th>
    <th width="50%">💻 搜索请求的竞态条件</th>
  </tr>
  <tr>
    <td><a href="examples/demos/philosophy.md"><img src="docs/images/philosophy.png" width="100%" alt="Mermaid 论证图展示两个前提、反驳意见和建议追问" /></a></td>
    <td><a href="examples/demos/coding.md"><img src="docs/images/coding.png" width="100%" alt="代码审查卡片中的文件链接、修改建议、测试提示和两个后续问题" /></a></td>
  </tr>
  <tr>
    <td><strong>沿着论证图梳理前提</strong>，展开反驳意见，再选择一个问题加入草稿。</td>
    <td><strong>跳到对应代码行</strong>，检查建议的改动，展开时序图查看哪个请求先完成。</td>
  </tr>
</table>

点击截图可查看提问、操作说明和完整回复。截图来自 DSH Web，由本地服务回放预先编写的示例，所有财务数据均为虚构。示例和技术文档保留英文。

## 🚀 安装

1. 在 DSH Web 中打开**插件 → 添加插件**。如果需要选择安装方式，请选**安装第三方插件**。
2. 输入 `dsh-better-message-display@latest` 并确认安装。[npm 包](https://www.npmjs.com/package/dsh-better-message-display)已包含构建好的插件，无需自行编译。
3. 如果 DSH 提示重启，请先重启，再刷新页面。

如需通过命令行安装或更新，请使用 Node.js 24 或更高版本，停止 DSH Web 后执行以下命令。

```sh
dsh plugin --profile web add dsh-better-message-display@latest
dsh web
```

<details>
<summary><strong>从源码构建（开发用）</strong></summary>

使用 Node.js 24 或 26 和 pnpm 12.29.0。停止 DSH Web 后，在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm build
dsh plugin --profile web add "$PWD"
dsh web
```

这样会将当前源码目录链接到 Web 配置。请保留该目录，更新代码后重新构建。

如需安装打包副本，请将最后两条命令替换为以下命令。

```sh
pnpm pack --out "$PWD/plugin.tgz"
dsh plugin --profile web add "$PWD/plugin.tgz"
dsh web
```

</details>

<details>
<summary><strong>已验证的 DSH 版本</strong></summary>

| Web 系列 | 通过验证的版本 |
| --- | --- |
| 0.2 | `0.2.2-rc.5`、`0.2.3-alpha.2`、`0.2.3-alpha.3`、`0.2.3-alpha.4` |
| 0.3 | `0.3.0-rc.1`、`0.3.0-rc.2` |

可以继续使用 0.2。有关 `0.2.3-alpha.1` 的启动问题，请参阅[兼容性说明](docs/dsh-integration.md)。桌面端仅在 `0.3.0-rc.1` 上验证过 Mermaid 缩放。

</details>

## 💬 快速上手

在**插件**中确认已启用**消息显示增强**，然后新建对话，试试这样提问。

> 请使用 better-message-display 技能，画一张 Mermaid 流程图，展示读取 → 转换 → 渲染三个步骤。再用柱状图展示各步骤的耗时，分别是 15、25 和 60 毫秒。你会先优化哪一步？

将鼠标移到示意图上，或用键盘聚焦控件，即可缩放、查看源码或导出 SVG。图表还支持导出 PNG。如果收到纯文本，可以要求模型分别使用 `mermaid` 和 `chart` 代码块。

插件会添加一条简短的系统提示，并注册一个按需加载的[技能](src/guidance.ts)。普通的 `html`、`json` 和 `diff` 代码块仍显示源码。建议追问只会填入草稿，审查卡片只展示修改建议。是否发送或编辑由你决定。

## 🔧 设置

在**设置 → 通用设置 → 语言**中选择界面语言。插件跟随 DSH，提供英文和简体中文，其他语言使用 DSH 的回退顺序。切换语言会更新控件，原始回复、草稿和运行中的组件保持不变。

在**设置 → 消息显示**中调整以下偏好。

| 设置 | 选项 |
| --- | --- |
| 显示密度 | 选择**标准**，或使用**紧凑**来缩小间距。 |
| Mermaid 缩放 | **自动**（默认）保持标签清晰易读。选择**适应宽度**可免去横向滚动，**100%** 按原始大小显示。工具栏的缩放操作只影响当前示意图。 |
| 交互预览位置 | 默认使用原生右侧栏。安装[兼容版本](docs/dsh-integration.md#integration-choices-and-limits)的 [Better Sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) 后，也可使用底部工作台或浮动窗口。 |
| 自动运行交互式 HTML 组件 | 默认关闭，方便运行前检查源码。开启后，内联 HTML 可能在回复生成期间、重新打开对话或停止回复后运行。 |

插件将这些偏好保存在当前浏览器的本地存储中。如果保存失败，请在刷新前查看相应设置旁的提示。

> [!IMPORTANT]
> **打开工作区 HTML 文件前请核对路径。** 文件始终需要点击才会加载。未验证或已更改的文件还需确认才能运行。父目录中的符号链接可能指向工作区外部。
>
> iframe 限制脚本和网络访问。组件自行跳转时，网络请求可能在 iframe 被移除前发出。可选的 Tailwind 支持会从 Google CDN 加载脚本。下载的 HTML 在打开后会在沙箱外运行。详见 [HTML 隔离与执行规则](docs/generative-ui.md)。

### 停用或卸载

在**插件**中关闭插件。如果控件仍然可见，请重启 DSH Web 并刷新页面。如需卸载，停止 DSH Web 后执行以下命令。

```sh
dsh plugin --profile web remove dsh-better-message-display
```

## 🛠️ 开发

运行 `pnpm check` 进行类型检查、构建、文档和示例校验，并运行测试。

[设计目标](docs/intent.md) · [架构](docs/architecture.md) · [区块语法](docs/components.md) · [流式渲染](docs/streaming.md) · [测试](docs/testing.md)

[MIT](LICENSE) © 2026 Adversarr。构建时会将第三方许可声明写入 `lib/THIRD_PARTY_NOTICES.txt`。
