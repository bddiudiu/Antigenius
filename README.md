# GravityKit

GravityKit 给 Antigravity Desktop 和 `agy` 增加本地工作区工具。桌面端通过本机 Chrome DevTools Protocol（CDP）加载界面模块，终端状态栏单独运行。运行时只使用 Node.js 内置模块，无需构建，也不修改应用安装包。

本项目参考 [Anti-Claude](https://github.com/hongqi7/Anti-Claude) 的使用场景和本地分支行为，独立编写运行时、界面、样式、词条和测试。沿用与 Antigravity 互操作所必需的接口名和文件格式。行为差异及验证边界见[兼容性记录](docs/compatibility.md)。

## 开始使用

需要 Node.js 22.13 或更高版本。私有仓库的克隆和更新需要 GitHub 读取权限。安装后请保留仓库目录，后台服务和状态栏都从这里运行。

```sh
git clone https://github.com/bddiudiu/gravitykit.git
cd gravitykit
node bin/gravitykit.mjs probe
node bin/gravitykit.mjs doctor
```

`probe` 只检查本机桌面的连接能力和界面入口。窗口未打开或没有调试端口时，`verified` 为零。正常退出桌面应用后，可以用 `node bin/gravitykit.mjs launch` 启动带有本地调试端口的实例。GravityKit 不会强制终止现有窗口。请勿将调试端口转发到网络。

### 桌面端

```sh
node bin/gravitykit.mjs install
```

安装会配置用户级后台服务，启用详细步骤显示，在用户级 `~/.gemini/AGENTS.md` 加入可移除的协作规则。检测到 agy 或既有 CLI 配置目录时，也会尝试启用状态栏。已有自定义状态栏会保留。若另一套界面增强正在运行，建议先停用它，避免同时接管同一个输入框或模型菜单。

在窗口内点击 **GravityKit**，或使用 **Alt / Option + Shift + G** 打开偏好设置。默认英文，可选择简体中文。桌面端功能包括以下几组。

| 区域 | 功能 |
| --- | --- |
| 对话 | 平铺执行过程、回合结束收起、运行计时、长代码折叠、撤回重编和长粘贴附件 |
| 文件 | 单行文件列表、展开与收起、复制路径或内容、定位、另存及编辑器入口 |
| 模型 | 模型分组、数字键切换、思考强度和编排模型入口。按 Alt / Option 点击可使用原生菜单 |
| 用量 | 上下文占用、压缩、生成速度、首词耗时、缓存、套餐额度和子会话统计 |
| 工作区 | 最近对话、项目指令、参考文件、关联目录、项目草稿、定时任务、Git 与扩展清单 |
| 自定义 | 技能和子智能体的创建与导入、界面词条、个人样式及可选本地脚本 |

如需先观察运行情况，可仅在前台执行 `node bin/gravitykit.mjs serve`。按 Ctrl+C 断开并清理界面。已在后台运行时无需重复启动。

### 仅终端

```sh
node bin/gravitykit.mjs install --cli-only
```

此模式不注册桌面服务。状态栏从标准输入读取 agy 遥测，按终端宽度显示模型、上下文比例、目录、Git 分支和运行状态。设置 `NO_COLOR=1` 可关闭颜色。

### 安装选项

| 选项 | 作用 |
| --- | --- |
| `--cli`、`--no-cli` | 显式包含或跳过 CLI |
| `--no-service` | 跳过系统服务注册，需要时用 `serve` 启动 |
| `--no-steps` | 保留原生详细步骤偏好 |
| `--no-rules` | 保留原有全局协作规则 |
| `--no-cli-statusline` | 跳过终端状态栏设置 |
| `--replace-status` | 明确允许接管已有状态栏，记录原值以便恢复 |

## 项目权限与配置

先通过项目面板的系统选择器添加目录，或在终端登记项目。仅登记自己信任的目录。系统和凭证路径、越界访问及符号链接会受到限制。

```sh
node bin/gravitykit.mjs trust /path/to/project
node bin/gravitykit.mjs projects
node bin/gravitykit.mjs forget <project-id>
```

项目指令写入所选项目根目录的 `AGENTS.md`。保存前会检查版本，避免覆盖同期编辑。关联关系和引用路径记录在用户目录。定时任务会写入 Antigravity 的原生 sidecar 配置，由宿主执行。取消项目前请核对任务，`forget` 只撤销登记，不会删除文件或停止已建任务。

```sh
node bin/gravitykit.mjs config
node bin/gravitykit.mjs config language zh
node bin/gravitykit.mjs config visibleFiles 6
node bin/gravitykit.mjs config clip true
node bin/gravitykit.mjs config clipLength 2500
```

文件卡片默认显示 4 行，可选 1 至 15 行。长粘贴转附件默认关闭，阈值默认 2,000 字符，可调范围为 1,000 至 8,000 字符。

如果已有旧版偏好，可用 `node bin/gravitykit.mjs import-settings /path/to/config.json` 导入可识别的设置值。导入器不会执行脚本、拷贝旧样式或接管其他安装。

| 路径 | 用途 |
| --- | --- |
| `~/.gemini/gravitykit/settings.json` | 功能开关与阈值 |
| `~/.gemini/gravitykit/installation.json` | 安装记录和恢复所需的字段 |
| `~/.gemini/gravitykit/workspaces.json`、`projects/` | 授权目录与项目元数据 |
| `~/.gemini/gravitykit/personal.css`、`zh.json` | 可选样式和英文到中文的词条覆盖 |
| `~/.gemini/gravitykit/personal.js` | 可选本地脚本，默认关闭。仅在信任其内容时由 CLI 设置 `customScript true` |

## 更新与卸载

```sh
node bin/gravitykit.mjs check-update
node bin/gravitykit.mjs upgrade
node bin/gravitykit.mjs uninstall
```

设置页默认检查新版本，可用 `config autoCheck false` 关闭。检查会访问本项目的 Git 远端，信任的更新源为 `bddiudiu/gravitykit`。升级需位于干净的 `main` 分支，远端存在新提交且版本号更高。校验失败时，若工作区仍然干净，会恢复升级前的提交。界面资源会重新加载，已运行的 Node.js 后台模块在下次启动时更新。无人值守升级默认关闭，可通过 `auto-update-on` 与 `auto-update-off` 管理。

卸载会注销已登记的服务，撤回受管理的规则与配置。用户自行修改的配置、已创建的项目内容、技能、子智能体和定时任务会保留。需要停止定时任务时，请先从项目面板删除相应任务。

## 开发与验证

```sh
npm ci
npm run verify
npm run smoke
```

`verify` 包含语法检查、注入脚本编译、ESLint、Prettier 和自动化测试。`smoke` 使用临时 Chrome 配置与模拟宿主页测试实际 CDP 连接，可通过 `CHROME_BIN` 指定 Chrome 路径。测试不需要真实的会话数据库或第三方模型账号。

| 目录 | 职责 |
| --- | --- |
| `bin/` | 管理命令、独立终端状态栏 |
| `src/desktop/` | 桌面探测、连接、页面注入和热重载 |
| `src/client/` | 可独立清理的界面模块、主题、中文词典 |
| `src/` | 安装、系统服务、权限、数据读取、更新和配置 |
| `scripts/`、`test/` | 离线检查、浏览器验证及回归测试 |
