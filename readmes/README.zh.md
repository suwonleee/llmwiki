<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
    <img src="../assets/banner.png" alt="Quiz_wiki" width="100%">
  </picture>
</p>

# llmwiki · Quiz_wiki

仓库里的一个 wiki，所有编码智能体共同读写。

[English](../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **中文**

llmwiki 把项目的决定集中在你自己 git 仓库的 `docs/wiki/` 文件夹里。Claude Code、Codex 和 OpenCode 都写入并读取这个文件夹，因此下一次会话一开始就知道做过什么决定、为什么这样决定。只用一个工具就够了；如果使用多个工具，它们共享同一个文件夹。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/flow-zh-dark.svg">
    <img src="../assets/flow-zh.svg" alt="智能体在提交时向 docs/wiki 写入一条简短备忘。之后任何智能体都能按主题找到该页面，并先说明过去的决定。" width="100%">
  </picture>
</p>

- **提交时保存：** 智能体提交时可以附带一条 10 行以内的备忘，记录新规则、有理由的选择，或不应重犯的失败。
- **按主题查找：** 每次请求，智能体会搜索页面标题，只阅读符合主题的 1 到 3 页。如果请求与过去的决定冲突，它会先告诉你。
- **成本低：** 即使 wiki 有 340 页，会话开始时读取的内容也不到 7 KB。[查看成本](#成本)
- **归你所有：** 存放在 git 中的 Markdown，遵循 Open Knowledge Format（OKF v0.2）。存储与搜索由本机的 Bun、SQLite 完成。启用之前，不会在任何项目中生效。
- **测验：** `/wiki-quiz` 会就你自己的决定提问，帮你也记住它们。

## 选择安装方式

| | 完整安装 | 插件 | 不安装 |
|---|---|---|---|
| 可用工具 | Claude Code、Codex、OpenCode | Claude Code、Codex | 能读取 `AGENTS.md` 的智能体 |
| 读取 wiki，在提交中附带备忘 | ✔ | ✔ | ✔ |
| `/wiki-save`、`/wiki-ask`、`/wiki-quiz` 等 | ✔ | ✔ | — |
| `llmwiki` 命令、积累以往会话 | ✔ | — | — |
| 需要 | Git、[Bun](https://bun.sh) **1.2.21 或更新版本** | Git、Bun **1.2.21 或更新版本** | 无 |

同一个项目中，每个人可以选择不同的方式。它们使用的都是同一个 `docs/wiki/`。

## 快速开始

### 1. 安装

**完整安装：**

```bash
cd ~
git clone https://github.com/suwonleee/llmwiki.git
cd ~/llmwiki
./setup.sh
```

安装脚本会连接它找到的所有编码智能体，并在最后简短列出接下来要做的事。如果想交给智能体来做，请在此目录启动 `claude`、`codex` 或 `opencode`，粘贴以下内容：

```text
Read setup_text.md and install llmwiki for this machine and the coding agent I am currently using. Follow the file exactly, run the health checks, and tell me about any manual step that remains.
```

- **只在 VS Code 或桌面应用中使用 Claude Code：** 先在那里打开一次，再运行 `./setup.sh --harness claude`。
- **Codex：** 按安装提示在 `/hooks` 中检查并信任钩子。**OpenCode：** 安装后重启一次。
- **Windows：** 在 Git Bash 中运行安装。WSL2 与 Linux 相同。
- 如需可复现的安装，请在 setup 前从 [Releases](https://github.com/suwonleee/llmwiki/releases) 选择标签。

**插件**（Claude Code 2.1.275 或更新版本；Codex 和旧版本请看[指南](GUIDE.zh.md#其他安装方式)）：

```bash
claude plugin install llmwiki --marketplace suwonleee/llmwiki
```

**不安装：** 把[智能体说明](AGENT-GUIDE.md)中的英文段落粘贴到项目的 `AGENTS.md`。Claude Code 还需要在 `CLAUDE.md` 中加一行，说明中有写法。跳过第 2 步。

### 2. 为项目启用

- **完整安装：** 运行下面的命令。如果是智能体执行的安装，也可以在同一会话中让它来做。
- **插件：** 在 Claude Code 中打开项目，输入 `/wiki-doctor 在这个项目中启用 llmwiki`。

```bash
~/.local/bin/llmwiki init /absolute/path/to/my-project
```

安装结束时会显示一行命令，运行后只需输入 `llmwiki`。原生 Windows 的 PowerShell 中使用 `bun <clone>/src/cli.ts init <repo>`。

然后提交 `docs/wiki/`，以及一同生成的 `.gitignore`、`.gitattributes` 和 `.mailmap`。这样其他工具和同事才能读到同一个 wiki。

### 3. 照常工作

在项目中开始新会话。备忘会随提交写入，页面由智能体自己查找。下面的命令只在需要更多时使用：

| 何时 | Claude Code / OpenCode | Codex |
|---|---|---|
| 需要详细保存的会话结束时 | `/wiki-save` | `$wiki-save` |
| 不定期（积压、深度整理） | `/wiki-deep` | `$wiki-deep` |
| 向 wiki 提问 | `/wiki-ask` | `$wiki-ask` |
| wiki 看起来有问题 | `/wiki-doctor` | `$wiki-doctor` |
| 做测验 | `/wiki-quiz` | `$wiki-quiz` |

只有在提交时或你要求保存时，才会创建、修改或删除 wiki 知识。智能体所做的提交，无论是否由你要求，都可能附带一条 10 行以内的备忘，可在 diff 中查看；保存提示不代表写入授权。如果不需要备忘，请告诉智能体不要改动 wiki，或设置 `LLMWIKI_SAVE_NUDGE=off`。

```bash
llmwiki status /absolute/path/to/my-project
llmwiki --help
llmwiki --version
```

用 `llmwiki <command> --help` 查看单个命令的说明。[保存流程与设置](GUIDE.zh.md#保存与检索)

## 成本

以下数值来自使用 Claude Code 的小规模试验，会因环境而异。

| 何时 | 增加的量 |
|---|---|
| 会话开始 | 5 页的 wiki 为 2.8 KB，340 页的 wiki 为 6.6 KB |
| 会话的首次提交 | 一次提示，约 700 字节。写了备忘的会话输出增加 800–900 token，没有内容可记的会话约增加 200 token |
| 智能体查找页面 | 在 20 个真实请求中，输入 token 比没有 wiki 时多约 6% |
| 后台 | 除非设置 `LLMWIKI_LLM_CMD`，否则不调用模型 |

测量方法与局限见[指南](GUIDE.zh.md#有用吗)。

## v0.16.0 的变化

- **提交时附带备忘。** v0.15.0 只在你要求保存时写入 wiki，而这很容易忘记。
- **按主题查找页面。** 以前只要词语重合，每次提问都会提示页面，其中大多与请求无关。现在由智能体在标题中查找主题。
- **减少安装时的障碍。** 即使编辑器或桌面应用启动智能体时 `PATH` 中没有 Bun，钩子也能工作。没有 `claude` 命令也能为 Claude Code 安装。插件不再把钩子绑定到更新后会消失的文件夹。

如果你使用插件并运行过 `/wiki-doctor`，请在更新后再运行一次。[全部变更](https://github.com/suwonleee/llmwiki/releases)

## 更新与卸载

更新是手动的。pull 后再次运行 setup，以更新守护进程和已安装的 OpenCode 插件。之后重启 OpenCode。

```bash
cd ~/llmwiki
git pull && ./setup.sh
```

```bash
claude plugin marketplace update llmwiki && claude plugin update llmwiki@llmwiki   # 插件
```

```bash
./setup.sh --uninstall
```

移动或删除 clone 前先卸载。项目中的 wiki 文件会保留；只有需要删除本地运行状态时才添加 `--purge-data`。

## wiki 格式：OKF v0.2

wiki 遵循 [Open Knowledge Format v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format/blob/main/SPEC.md)：带类型的 YAML 元数据、来源、相对 Markdown 链接、目录索引和日期日志，可在 llmwiki 之外阅读。v0.14.0 之前创建的 wiki 仅在你选择时转换。

```bash
llmwiki okf /path/to/project            # 预览变更
llmwiki okf /path/to/project --commit   # 检查后应用
llmwiki okf --bundle /path/to/project/docs/wiki  # 检查格式
```

## 文档

- [使用指南](GUIDE.zh.md) — 其他安装方式、配置、团队使用、故障排查和测量结果。
- [智能体说明](AGENT-GUIDE.md) — 不安装引擎也能使用 wiki 的方法（英文、韩文）。
- [安装详情](../reference/INSTALLATION_FLOW.md) · [setup_text.md](../setup_text.md)
- [贡献指南](../CONTRIBUTING.md) · [Architecture](../ARCHITECTURE.md) · [Support](../SUPPORT.md)
- [隐私](../PRIVACY.md) · [许可证: Apache-2.0](../LICENSE)

引擎在本地存储和搜索。编码智能体遵循其自身的提供商设置。小规模对照实验和一位开发者的使用数据均在指南中注明局限，不能视为普遍的准确率保证。
