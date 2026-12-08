# DSH SuperTools · Harness 效率工具集

[![npm](https://img.shields.io/npm/v/%40renyuluo%2Fdsh-supertools?style=flat-square&color=3478f6)](https://www.npmjs.com/package/@renyuluo/dsh-supertools)
[![release](https://img.shields.io/github/v/release/luorenyu/dsh-supertools?style=flat-square&label=release&color=3478f6)](https://github.com/luorenyu/dsh-supertools/releases/latest)
[![CI](https://github.com/luorenyu/dsh-supertools/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/luorenyu/dsh-supertools/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-3478f6?style=flat-square)](LICENSE)
[![DeepSeek Harness plugin](https://img.shields.io/badge/DeepSeek_Harness-plugin-7652b7?style=flat-square)](https://github.com/luorenyu/dsh-supertools)

**简体中文** | [English](README.en.md)

为 **DeepSeek Harness** 制作的本地效率工具集（原 DeepSearch），集成会话搜索、项目文件与内容搜索、独立编辑器及 Git 变更浏览。

- **中文片段也能搜**：不依赖 FTS 分词，支持连续中文子串、英文大小写不敏感和字面符号。
- **正文搜索**：会话标题、用户输入、助手已完成的最终回复；命中摘要直接高亮，展示消息的本地日期与时间。
- **当前会话优先**：先从当前会话最新消息往前搜索，再自动逐批扫描其他会话。
- **原生会话定位**：打开 DSH 原生会话，加载精确消息并尝试滚动、高亮，不替换详情页。
- **范围与外观**：项目 / 工作区过滤、可选归档；毛玻璃、跟随主题、自定义颜色、不透明度与模糊。
- **可选手动未读**：设置开关控制侧栏右键标记，复用原生左侧未读点；再次打开自动已读，标记仅保存在本机。
- **本机搜索历史**：停顿 1 秒记录关键词，最多 30 条；重搜、删除和默认起始 Tab 偏好，不存聊天正文。
- **项目直达与快捷键**：项目结果开启原生新会话并尝试展开侧栏；macOS 可选接管 `⌘K`，关闭恢复原绑定。
- **不上传聊天**：复用宿主认证与历史服务，不开额外生产监听端口，不修改消息；仅在你确认“恢复并打开”时取消归档。

## 功能预览

除特别标注的侧边栏重绘示意外，以下图片使用**真实插件组件 + 隔离模拟宿主 + 虚构演示数据**生成；均非你的聊天记录或 DSH 原生页面截图。原生消息跳转需在真实宿主中验证，演示页不模拟“定位成功”。

### 全文搜索、命中摘要与准确时间

![正文搜索：中文命中摘要与消息日期时间](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/01-search.png)

### 项目与工作区范围

![按项目与工作区缩小搜索范围](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/02-projects.png)

### 归档会话

![可选搜索归档会话](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/03-archived.png)

### 三种面板外观

![局部毛玻璃搜索面板](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/04-glass.png)

![跟随宿主主题](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/05-theme.png)

![自定义底色、不透明度与模糊](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/06-custom.png)

### 扩展小功能：手动未读

在设置中开启后，通过侧栏右键菜单标记未读 / 已读；再次进入会话自动清除。标记和开关仅保存在本机。设置图来自真实插件组件；右键菜单图使用高还原侧边栏重绘，嵌入统一功能卡片。重绘图不是原生截图或运行验证证据。

![设置中开启会话未读标记](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/07-unread-settings.png)

![右键菜单标记未读与左侧状态点示意](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/08-unread-menu.png)

### 搜索历史与紧凑设置

关键词在本机保存；可选择默认历史、重搜或删除。设置中的 ⌘K 演示使用内存模拟快捷键服务，不代表修改真实宿主配置。

![搜索历史与默认起始 Tab](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/09-history.png)

![紧凑设置与可选 ⌘K 接管](https://raw.githubusercontent.com/luorenyu/dsh-supertools/v0.1.17/docs/images/10-settings.png)

## 安装

当前兼容目标为 **DSH Desktop 0.2.2-rc.5**；其他版本与平台尚未完成真实桌面回归。声明兼容范围为 `>=0.2.2-rc.3 <0.2.3`；目标宿主为 rc.5。

### 从 npm 安装（发布后可用）

公开包名为 [@renyuluo/dsh-supertools](https://www.npmjs.com/package/@renyuluo/dsh-supertools)。本次功能版本为 **0.2.0**。请使用下方命令安装；发布状态以 npm 版本页与 GitHub Release 为准。

```sh
dsh plugin --profile desktop add @renyuluo/dsh-supertools
```

原公开包 `@renyuluo/dsh-deepsearch` 已更名为 `@renyuluo/dsh-supertools`。

### 从 GitHub 安装

```sh
dsh plugin --profile desktop add 'https://github.com/luorenyu/dsh-supertools.git#v0.2.0'
```

也可以从 [Releases](https://github.com/luorenyu/dsh-supertools/releases) 下载安装包后安装：

```sh
dsh plugin --profile desktop add /path/to/renyuluo-dsh-supertools-0.2.0.tgz
```

> **重要：请勿使用无作用域的 npm 包名。**请使用 `@renyuluo/dsh-supertools`，或本仓库 GitHub / Release 地址。

从本项目旧版迁移时，请先关闭可选 ⌘K 接管，再卸载旧作用域包，随后安装新包，避免两份插件同时加载：

```sh
dsh plugin --profile desktop remove @renyuluo/dsh-deepsearch
dsh plugin --profile desktop add @renyuluo/dsh-supertools
```

这是替换本项目旧安装条目，不是建议卸载其他作者的同名插件。外观存储键保持不变；同一宿主页面来源下已有偏好会继续使用。

组件截图来自历史 0.1.17 版本；菜单场景仍保留已批准的虚构侧边栏重绘。所有演示使用隔离宿主和虚构数据，不展示私人会话；原生导航、快捷键持久化等须以真实宿主验证为准。

### 在 DSH 插件市场中发现

已提交 [市场收录申请 #15379](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/15379)，已合并（原 DeepSearch 条目）；新名称和版本需等待目录更新。[Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 是 `dshmarket` 使用的第三方社区目录；是否收录以 PR 合并和市场同步为准。**GitHub 发布不等于已经在市场上架。**

审核通过后，可在相应市场搜索 **DSH SuperTools** 或 **会话全文搜索**。请确认来源是 `luorenyu/dsh-supertools`，不是其他作者的同名插件。DSH 本体也支持自定义索引，各客户端配置的来源可能不同。

## 使用

| 操作 | 快捷键 / 入口 |
| --- | --- |
| 打开或关闭搜索 | macOS `⌘⇧K`；Windows / Linux `Ctrl⇧K`（未实机验证） |
| 选择结果 | `↑` / `↓` |
| 打开结果 | `Enter`；项目结果点击或回车将在该项目下开启原生新会话 |
| 关闭浮层 | `Esc` 或点击外部 |
| 搜索范围 | 全部 / 对话 / 项目，工作区下拉，含归档 |
| 调整面板与扩展功能 | 右上角「设置」 |

默认不占用 DSH 原生 `⌘K`，可在设置中选择接管；不占用其他搜索插件常用的 `⌘F`。

「含归档」默认勾选，可手动取消。未输入关键词时，最近对话显示所属项目与会话最后更新时间（本机时区，`年/月/日 时:分`）；缺失的项目或时间分别显示「未分配项目」「时间未知」。外观恢复默认使用模糊滑条后的回转箭头图标，悬停可见说明。

未输入关键词时，可切换「最近对话 / 搜索历史」。「默认历史」位于「含归档」左侧，勾选后「搜索历史」排在第一位，取消后「最近对话」排在第一位；切换偏好不跳走当前内容，每次重新打开选中第一项（仅本机保存）。关键词停顿 1 秒后记录，中文输入法组词期间不记录；最多 30 条、同词去重、最近使用优先。点击或回车选择历史会重新搜索，不会直接打开会话；支持单条删除与清空，不保存结果或聊天正文。

输入中文片段或英文关键词后，搜索自动继续，不需要逐页点击。结果随扫描逐步出现；只有扫描完成且没有命中才显示没有找到。读取失败、超时、未完成与 200 条结果上限会单独提示。切换关键词或关闭面板会取消旧任务。

点击正文结果后，插件打开原生会话，使用 `sessionId + seq` 检查精确消息是否存在，随后尝试定位原生行并高亮。提示区可以返回搜索或清除高亮；切换会话或其他功能页时释放定位资源。标题结果仅打开会话，不冒充消息定位成功。

项目结果会先进入该项目的原生新会话页，再尝试一次性展开左侧目标项目及折叠的父级，并将项目和新会话滚动到可见区域。手动滚动、继续操作或打开其他结果会终止定位；侧栏收起、平铺/筛选视图或宿主结构变化时可跳过，不影响新会话打开。工作区下拉仍只筛选搜索范围。

### 项目内容搜索与编辑器

从 DSH SuperTools 的「项目内容」入口打开文件内容搜索。范围是当前已连接会话在宿主上提交的工作目录，而不是工作区下拉中的任意项目或客户端传入的路径。只搜索已保存的 UTF-8 文本；默认跳过忽略文件、依赖/构建目录及常见秘密配置，不遍历符号链接。需要宿主可用的 ripgrep（rg）。

支持字面量、大小写、整词和正则搜索，以及项目内目录、包含/排除 glob；按文件显示行号和高对比摘要高亮。文件标题、悬停和选中行具有独立样式，悬停不改变选中项。点击结果前再次核验项目与文件边界，再在 DSH SuperTools 自有的原生右侧代码编辑器定位。编辑保存后用刷新重新搜索；未保存缓冲区不参与匹配。

本地修正版将「项目内容」放在会话原生 Tab 中，不再占用底部工作台；空白会话提供兼容入口，保留原有草稿。实际项目路径在搜索前显示，高级过滤默认收起。结果按文件分组，支持键盘选择与回车打开，打开右侧文件不会丢失搜索内容。完整无结果与未完成扫描分开提示；达到预算或跳过不可搜索文件时展示原因，不将部分扫描冒充全项目零命中。

新版独立编辑器不依赖 Better Sidebar，也不拦截它的文件类型。修改基线是加载内容或最近成功保存内容，不是 Git HEAD：绿色新增、蓝色修改、灰色删除锚点（可展开旧文本），并辅以符号。保存采用提交时的快照，保存期间新增编辑仍保持未保存状态；外部文件变化不会被静默覆盖。独立文件 Tab 提供保存／放弃／取消关闭；宿主外层关闭或应用退出仅提供有界本机草稿恢复，不承诺全局退出拦截。原有 Better Sidebar 本机补丁与新版无运行依赖，仍独立保留。这些功能包含在 0.2.0 中；实机验收及性能结果另行记录。

项目搜索页使用透明背景，文字跟随当前对话主题，仅关键词使用可读高亮。切换会话或项目会清空旧搜索并返回「对话」，只收起 DSH SuperTools 自己的编辑器；未保存文件和撤销历史按会话＋实际项目隔离保留，不自动保存或丢弃。原生外层标题固定为「DSH SuperTools编辑器」。

桌面端新增 `⌘⇧F`（Windows/Linux 为 `Ctrl⇧F`，未实机验证）项目内容弹窗；网页端不声明此默认绑定，以保留宿主原绑定，可用按钮打开，以及双击 Shift 的项目文件弹窗，复用 DSH SuperTools 外观。文件弹窗目前提供 Files / Text，不声称实现 IDE 的语义 Classes / Symbols / Actions；快捷键冲突时不会覆盖其他绑定。双 Shift 只识别两次完整无修饰按下/释放，支持侧栏终端获得焦点时触发；不拦截终端输入，仍避开输入法组词和内嵌网页。

双击 Shift 的「文件／文本」、⌘⇧F 和编辑器显示当前工作区已保存文件相对 Git HEAD 的状态和增删数；文件树也标记包含变更的目录。预览和编辑器标记变更行，不改变原行号。编辑器可跳到上／下一处变更，或查看只读的「与 HEAD 对比」；有未保存编辑时暂停 Git 行标记。

「仅变更文件」可与目录、文件掩码叠加，仍匹配这些文件的全部可搜索内容。打开文件后，可从右栏「返回搜索结果」；也可以将一份结果固定到右栏。固定结果是当前会话和项目内的快照，不会随新搜索自动更新。

三种搜索弹窗共用主题／自定义颜色、透明度与模糊设置。可从边缘或四角对称调整宽高，始终保持在 Harness 窗口中心；分别记住尺寸并支持恢复。项目弹窗的结果／预览分隔条支持上下拖动和方向键，分别记住比例。单击结果显示只读完整文件（不是七行上下文片段），自动定位命中行并高亮，可上下及横向滚动；同一文件切换命中复用本次读取，关闭或改变搜索后重新读取。双击或回车打开编辑器；文件路径匹配也有安全的文字高亮。预览沿用 UTF-8／512 KiB 等安全读取限制，不能完整加载时明确报错，不伪装为全文。全文头部提供清空、大小写、全词、正则，以及真实的项目／目录／自定义范围与可选文件掩码（例如 `*.kt, *.java`），排除规则收在高级筛选中，不虚构 IDE Module 语义。

### 可选接管原生 ⌘K

在「设置」开启「使用 ⌘K 打开 DSH SuperTools」后，macOS 桌面端通过 DSH 官方快捷键接口将原生会话搜索让位给 DSH SuperTools；⌘⇧K 保留。默认关闭，关闭时恢复开启前的原绑定，而不是强制重置你的自定义快捷键。该选项会写入 DSH 快捷键配置，并在本机保存恢复备份；刷新后保留。

**卸载插件前请先关闭接管。** 直接卸载不会自动恢复宿主配置；可在 DSH 快捷键设置中恢复「会话搜索」，并清除 DSH SuperTools 的绑定。若写入失败或期间被其他设置修改，插件会尝试安全回滚，保留备份并提示恢复，不覆盖新配置。当前只支持 macOS 桌面端，不是任意快捷键录入器。

### 打开归档结果

勾选“含归档”后，归档会话的标题与正文结果显示 **「已归档」** 标签。点击时保留搜索结果并请求确认；只有选择 **「恢复并打开」** 才调用宿主取消归档，然后进入原生会话并尝试定位。选择「取消」不会改变归档状态。

恢复失败或超时会保留结果并提示原因，不静默跳转，也不自动重新归档。恢复请求发出后不能保证撤回；关闭面板或更换查询只会取消后续自动跳转，宿主仍可能完成已确认的恢复操作。

## 外观

- **毛玻璃**：优先使用宿主输入框玻璃底色，仅对搜索面板覆盖区域模糊。
- **跟随 DSH**：使用宿主主题的实色底板。
- **自定义**：颜色、不透明度 55–100%、模糊 0–32px，可恢复默认。

不暗化全屏，不模糊整个 DSH 页面。兼容壁纸插件的实色弹窗覆盖规则，修正只作用于 DSH SuperTools 自己。偏好存于本机 `localStorage`；禁止存储时仍可在本次使用。系统要求降低透明度或不支持模糊时使用实色回退。

## 侧栏定位与原生风格图标

工作区标题中、搜索按钮左侧提供「定位当前会话」：只展开当前主会话所属项目及父级，并在列表内滚动到该会话，不切换会话、不清空搜索或筛选，也不收起其他项目。被筛选隐藏、没有唯一主会话或宿主结构不兼容时会提示或安全跳过。该按钮使用当前 DSH 结构的小范围兼容适配，不是公开稳定的侧栏定位接口。

编辑工具栏的查找、保存、文件树按钮复用宿主原生图标；撤销／重做使用同尺寸、同线宽的自定义 SVG。未读菜单使用信封 SVG，并沿用原来的本机标记行为。DSH Mobile 中阅读不会清除此标记；当前宿主没有公开手动未读写入接口，本次未实现跨设备同步。

## 扩展小功能 · 手动未读

在右上角「设置」开启「会话未读标记」（默认关闭）。右键侧栏会话可标记为未读或已读，未读标记复用 DSH 原生 `StateDot` 未读组件，在会话名称左侧显示，颜色与尺寸跟随宿主。再次进入会话时清除手动标记；在当前会话上标记不会立即清除。

开关与标记保存在当前客户端本机，不跨设备同步，也不修改宿主原生完成提醒。关闭功能隐藏菜单和圆点但保留标记；与原生状态点共用左侧位置，运行中、待交互及原生完成提醒优先显示；归档和空白会话不显示手动圆点。无法保存本机存储时，设置区会提示，本次使用仍有效。

## 隐私与限制

- 通过宿主公开历史服务读取，不直接解析私有聊天文件，不上传聊天、不写入原始消息。搜索 API 使用宿主 `connection.fetch` owner 认证路由。
- 默认搜索普通会话标题、用户输入及已完成助手最终回复；排除工具输出、推理、子智能体与未完成回复。界面默认勾选「含归档」，可手动关闭；底层 API 仍需显式请求归档。
- 搜索采用有界内存、短期游标和逐批扫描，**不是持久增量索引**。超长历史首次查询可能较慢；最多显示 200 条命中，游标闲置两分钟过期后需重搜。
- 每个会话首次读取的历史切面构成本次范围；扫描期间新追加内容需要重新搜索才会出现。版本变更或历史截断会明确要求重新搜索。
- 会话搜索中的「项目」结果来自宿主已登记工作区；独立「项目内容」功能另行搜索当前已连接会话的已保存文本文件，不提供命令执行。
- 消息时间按本机时区显示为 `YYYY/MM/DD HH:mm`，缺失或非法时间不编造。
- 精确定位使用当前宿主 DOM 兼容适配，并非公开稳定滚动 API。折叠消息、Markdown 文本变形、非 Chat 视图、宿主升级或滚动策略可能导致无法定位或逐字高亮，插件会区分状态，不阻塞原生会话。

## 开发与测试

会话搜索使用原生 JavaScript；独立编辑器使用预打包 CodeMirror，当前分发预打包编辑器及第三方许可清单。Node.js 22+：

```sh
git clone https://github.com/luorenyu/dsh-supertools.git
cd dsh-supertools
npm test
npm run check
npm pack --ignore-scripts
```

核心测试覆盖字面匹配、中文与 Unicode 范围、历史投影、逆序分页、自动续搜、取消 / 超时 / 游标、原生定位生命周期、摘要渲染、时间和外观。组件截图和模拟服务测试不等于所有宿主版本、主题与平台实机验收。

代码分工：
- [client.js](client.js)：搜索浮层、快捷键、摘要、外观和原生定位适配。
- [host.js](host.js)：认证路由和请求限制。
- [search-core.js](search-core.js)：会话目录、最终回复投影、字串匹配和分页。
- [tests](tests)：无宿主单元 / 合约回归测试。

卸载：

```sh
dsh plugin --profile desktop remove @renyuluo/dsh-supertools
```

[MIT License](LICENSE) · [问题反馈](https://github.com/luorenyu/dsh-supertools/issues)
