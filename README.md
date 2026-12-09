# DSH SuperTools · Harness productivity toolkit

**简体中文** | [English](README.en.md)

为 **DeepSeek Harness** 提供本地效率工具：会话全文搜索、文件名与内容搜索、独立编辑器、Git 变更浏览、侧栏增强、流光效果和主题设置。

> **0.3.0 正式版**：通过 GitHub Release 安装，npm 可用性另行确认。

- [详细使用、安装与迁移](USAGE.md)
- [安全、隐私与限制](SAFETY.md)
- 快捷入口：macOS ⌘⇧K / Windows/Linux Ctrl⇧K；可选 ⌘K 接管（设置里关闭后恢复原生绑定）。
- [变更日志](CHANGELOG.md)

## 七个功能方向

会话、项目与编辑器静态图使用真实插件组件与隔离的 DSH 模拟宿主；sidebar-unread.png 与 sidebar-locate.png 是实际隔离 DSH Desktop rc.5 宿主中的原生侧栏标记捕获，数据为虚构会话，不是私人对话。其捕获记录见 [settings-capture-evidence.json](demo/settings-capture-evidence.json)。GIF 与设置图使用当前未修改渲染器、隔离浏览器、模拟宿主标记及虚构工作区/会话/活动生成，未调用模型，也不是原生 DSH 截图或实机验收；动效证据见 [motion-capture-evidence.json](demo/motion-capture-evidence.json)。

### 1. 会话搜索

中文片段、英文关键词和字面符号均可搜索，命中摘要高亮并显示本机时间；⌘⇧K / Ctrl⇧K 打开搜索，结果会验证 sessionId + seq，尝试原生消息行定位与高亮。空查询可看最近对话或搜索历史（最多 30 条关键词）。

![会话搜索](settings-examples/conversation.png)

### 2. 文件名搜索

按文件名和路径快速缩小项目范围，再进入内容搜索或编辑器；搜索范围受当前连接会话工作目录限制。

![项目文件](settings-examples/project-files.png)

### 3. 文件内容搜索

搜索已保存 UTF-8 文件，支持字面量、大小写、整词、正则、目录、文件掩码和仅变更文件（changed-only）；不搜索未保存缓冲区。

![项目内容搜索](settings-examples/project-content.png)

### 4. 编辑器与 Git

独立编辑器提供完整文件预览、保存快照、未保存保护，并显示保存内容相对 Git HEAD 的变更。

![Git 编辑器](settings-examples/git-editor.png)

### 5. 侧栏增强

手动未读默认关闭且仅保存在本机；定位当前会话会展开目标项目及父级并短暂高亮，不切换会话或清空搜索。

![未读标记](settings-examples/sidebar-unread.png)

![侧栏定位](settings-examples/sidebar-locate.png)

![侧栏定位动效（实际渲染器、隔离模拟宿主、虚构数据）](settings-examples/sidebar-locate.gif)

### 6. 独立流光效果

会话行和输入框可独立配置，跟随任务结构状态，支持减少动态；子会话活动会向父级行聚合。动图来自实际渲染器在模拟状态下的演示。

![流光示例（实际渲染器、隔离模拟宿主、虚构数据）](settings-examples/beam.gif)

### 7. 设置、外观与 About

毛玻璃、跟随宿主主题、自定义颜色/透明度/模糊均为本地偏好。打开 About 只查询固定公开 GitHub 仓库的 public star count：不发送 session、聊天、工作区、凭据或 referrer，不后台轮询，离线时优雅降级。

![设置示例（实际渲染器、隔离模拟宿主、虚构数据）](settings-examples/settings.png)

## 安装与兼容性

真实宿主目标为 DSH Desktop 0.2.2-rc.5，声明范围为 >=0.2.2-rc.3 <0.2.3。公开的 0.3.0 GitHub 安装命令：

```sh
dsh plugin --profile desktop add 'https://github.com/luorenyu/dsh-supertools.git#v0.3.0'
```

详见 [USAGE.md](USAGE.md) 与 [SAFETY.md](SAFETY.md)。

## 开发

使用 Node.js 22+，在本地运行：

```sh
npm test
npm run check
npm pack --ignore-scripts
```



[MIT License](LICENSE) · [问题反馈](https://github.com/luorenyu/dsh-supertools/issues)