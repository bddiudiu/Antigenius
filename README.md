# Antigenius

Antigenius 为 Antigravity Desktop 提供对话折叠、文件卡片、模型切换、用量统计和项目管理，也为 `agy` 提供可单独安装的终端状态栏。桌面端通过本机 Chrome DevTools Protocol（CDP）加载界面模块，不修改应用安装包。

本项目参考 [Anti-Claude](https://github.com/hongqi7/Anti-Claude) 的使用场景和本地分支行为，独立编写运行时、界面、样式、词条和测试。沿用与 Antigravity 互操作所必需的接口名和文件格式。行为差异及验证边界见[兼容性记录](docs/compatibility.md)。

## 开始使用

需要 Git 和 **Node.js 22.13 或更高版本**。运行时只使用 Node.js 内置模块，克隆后即可使用，无需安装 npm 依赖或构建。后台服务和状态栏会直接运行仓库中的脚本，安装后请保留仓库目录。

```sh
git clone https://github.com/bddiudiu/Antigenius.git
cd Antigenius
node bin/antigenius.mjs --version
```

以下命令均在仓库根目录执行。只使用 `agy` 时可直接跳到[仅终端](#仅终端)。已有旧版克隆时，请先看[仓库更名后如何迁移](#仓库更名后如何迁移)。

### 桌面端

打开 Antigravity Desktop，先检查连接。此命令不会安装服务或修改设置。

```sh
node bin/antigenius.mjs probe
```

如果 `verified` 大于零，说明已识别到兼容的桌面窗口。如果为零，请确认桌面应用已经打开。若应用未开放调试端口，正常退出后执行 `node bin/antigenius.mjs launch`，等主窗口加载完成再运行 `probe`。请勿将调试端口转发到网络。

确认连接后，安装并检查状态。

```sh
node bin/antigenius.mjs install
node bin/antigenius.mjs doctor
```

安装会配置用户级后台服务，启用详细步骤显示，在用户级 `~/.gemini/AGENTS.md` 加入可移除的协作规则。检测到 agy 或既有 CLI 配置目录时，也会尝试启用状态栏。已有自定义状态栏会保留。若另一套界面增强正在运行，建议先停用它，避免同时接管同一个输入框或模型菜单。

在窗口内点击 **Antigenius**，或使用 **Alt / Option + Shift + G** 打开偏好设置。默认英文，可选择简体中文。桌面端功能包括以下几组。

| 区域 | 功能 |
| --- | --- |
| 对话 | 平铺执行过程、回合结束收起、运行计时、长代码折叠、撤回重编和长粘贴附件 |
| 文件 | 单行文件列表、展开与收起、复制路径或内容、定位、另存及编辑器入口 |
| 模型 | 模型分组、数字键切换、思考强度和编排模型入口。按 Alt / Option 点击可使用原生菜单 |
| 用量 | 上下文占用、压缩、生成速度、首词耗时、缓存、套餐额度和子会话统计 |
| 工作区 | 最近对话、项目指令、参考文件、关联目录、项目草稿、定时任务、Git 与扩展清单 |
| 自定义 | 技能和子智能体的创建与导入、界面词条、个人样式及可选本地脚本 |

如需先观察运行情况，可仅在前台执行 `node bin/antigenius.mjs serve`。按 Ctrl+C 断开并清理界面。已在后台运行时无需重复启动。

### 仅终端

```sh
node bin/antigenius.mjs install --cli-only
node bin/antigenius.mjs doctor
```

此模式无需桌面端或 CDP，也不会注册桌面服务。默认会写入全局协作规则。如只想添加状态栏，安装时加上 `--no-rules`。已有自定义状态栏会保留。

状态栏从标准输入读取 agy 遥测，按终端宽度显示模型、上下文比例、目录、Git 分支和运行状态。设置 `NO_COLOR=1` 可关闭颜色。

### 安装选项

| 选项 | 作用 |
| --- | --- |
| `--cli`、`--no-cli` | 显式包含或跳过 CLI |
| `--no-service` | 跳过系统服务注册，需要时用 `serve` 启动 |
| `--no-steps` | 保留原生详细步骤偏好 |
| `--no-rules` | 保留原有全局协作规则 |
| `--no-cli-statusline` | 跳过终端状态栏设置 |
| `--replace-status` | 明确允许接管已有状态栏，记录原值以便恢复 |
| `--no-auto-update` | 关闭无人值守升级，仍可手动检查和更新 |

### 仓库更名后如何迁移

如果旧版已经安装，先在旧目录执行 `npm start -- uninstall`，再移动目录或更新代码。这样旧版安装器仍能找到自己的服务和安装记录。仅克隆过仓库的用户可跳过卸载。

在已有克隆的 `main` 分支上确认工作区干净后，更新远端并拉取更名提交。

```sh
git remote set-url origin https://github.com/bddiudiu/Antigenius.git
git pull --ff-only origin main
node bin/antigenius.mjs --version
```

本地文件夹名可以保留。如需改成 `Antigenius`，请在重新安装前完成。新版配置保存在 `~/.gemini/antigenius/`，不会自动迁移旧目录中的偏好和项目登记。按上面的桌面端或仅终端步骤重新安装即可。

## 项目权限与配置

先通过项目面板的系统选择器添加目录，或在终端登记项目。仅登记自己信任的目录。系统和凭证路径、越界访问及符号链接会受到限制。

```sh
node bin/antigenius.mjs trust "/path/to/project"
node bin/antigenius.mjs projects
```

将 `/path/to/project` 替换为实际项目目录。项目指令写入所选项目根目录的 `AGENTS.md`。保存前会检查版本，避免覆盖同期编辑。关联关系和引用路径记录在用户目录。定时任务会写入 Antigravity 的原生 sidecar 配置，由宿主执行。

撤销登记时，执行 `node bin/antigenius.mjs forget 项目ID`，将 `项目ID` 替换为 `projects` 返回的 `id`。此操作会保留项目文件和已建任务。

```sh
node bin/antigenius.mjs config
node bin/antigenius.mjs config language zh
node bin/antigenius.mjs config visibleFiles 6
node bin/antigenius.mjs config clip true
node bin/antigenius.mjs config clipLength 2500
```

文件卡片默认显示 4 行，可选 1 至 15 行。长粘贴转附件默认关闭，阈值默认 2,000 字符，可调范围为 1,000 至 8,000 字符。

如果已有 Anti-Claude 的 `config.json`，可用 `node bin/antigenius.mjs import-settings /path/to/config.json` 导入兼容的设置值。导入器不会执行脚本、拷贝旧样式或接管其他安装。

| 路径 | 用途 |
| --- | --- |
| `~/.gemini/antigenius/settings.json` | 功能开关与阈值 |
| `~/.gemini/antigenius/installation.json` | 安装记录和恢复所需的字段 |
| `~/.gemini/antigenius/workspaces.json`、`projects/` | 授权目录与项目元数据 |
| `~/.gemini/antigenius/personal.css`、`zh.json` | 可选样式和英文到中文的词条覆盖 |
| `~/.gemini/antigenius/personal.js` | 可选本地脚本，默认关闭。仅在信任其内容时由 CLI 设置 `customScript true` |

## 更新

```sh
node bin/antigenius.mjs check-update
node bin/antigenius.mjs upgrade
```

设置页默认检查新版本，可用 `config autoCheck false` 关闭。检查会访问本项目的 Git 远端，信任的更新源为 `bddiudiu/Antigenius`。升级需位于干净的 `main` 分支，远端存在新提交且版本号更高。校验失败时，若工作区仍然干净，会恢复升级前的提交。界面资源会重新加载，已运行的 Node.js 后台模块在下次启动时更新。无人值守升级默认关闭，可通过 `auto-update-on` 与 `auto-update-off` 管理。

## 卸载

卸载会注销已登记的服务，撤回受管理的规则与配置。用户自行修改的配置、已创建的项目内容、技能、子智能体和定时任务会保留。需要停止定时任务时，请先从项目面板删除相应任务。

```sh
node bin/antigenius.mjs uninstall
```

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
