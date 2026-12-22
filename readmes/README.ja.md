<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
    <img src="../assets/banner.png" alt="Quiz_wiki" width="100%">
  </picture>
</p>

# llmwiki · Quiz_wiki

リポジトリの中のwikiを、すべてのコーディングエージェントが読み書きします。

[English](../README.md) · [한국어](README.ko.md) · **日本語** · [中文](README.zh.md)

llmwikiは、プロジェクトの決定を自分のgitリポジトリの `docs/wiki/` フォルダに集めます。Claude Code・Codex・OpenCodeはこのフォルダに書き、このフォルダを読みます。次のセッションは、何をなぜ決めたかを知ったうえで始まります。ツールは一つで十分です。複数使う場合は、同じフォルダを共有します。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/flow-ja-dark.svg">
    <img src="../assets/flow-ja.svg" alt="エージェントはコミット時にdocs/wikiへ短いメモを残す。後から、どのエージェントもテーマでそのページを見つけ、過去の決定を先に伝える。" width="100%">
  </picture>
</p>

- **コミット時に保存:** エージェントがコミットすると、10行以内のメモを一緒に残せます。新しい規則、理由のある選択、繰り返してはいけない失敗を書きます。
- **テーマで検索:** 依頼ごとにエージェントがページのタイトルを探し、テーマに合う1〜3ページだけを読みます。依頼が過去の決定と食い違うときは、先に知らせます。
- **小さなコスト:** 340ページのwikiでも、セッション開始時に読む量は7KB未満です。[コスト](#コスト)
- **自分のファイル:** gitに入るMarkdownで、Open Knowledge Format（OKF v0.2）に従います。保存と検索は手元のBun・SQLiteで行います。有効にするまで、どのプロジェクトでも動きません。
- **クイズ:** `/wiki-quiz` が自分の決定を問題にするので、自分でも覚えておけます。

## インストール方法を選ぶ

| | フルインストール | プラグイン | インストールなし |
|---|---|---|---|
| 使えるツール | Claude Code、Codex、OpenCode | Claude Code、Codex | `AGENTS.md` を読むエージェント |
| wikiを読む、コミットにメモを付ける | ✔ | ✔ | ✔ |
| `/wiki-save`、`/wiki-ask`、`/wiki-quiz` など | ✔ | ✔ | — |
| `llmwiki` コマンド、過去セッションの蓄積 | ✔ | — | — |
| 必要なもの | Git、[Bun](https://bun.sh) **1.2.21以上** | Git、Bun **1.2.21以上** | なし |

同じプロジェクトでも、人によって違う方法を選べます。どれも同じ `docs/wiki/` を使います。

## クイックスタート

### 1. インストール

**フルインストール:**

```bash
cd ~
git clone https://github.com/suwonleee/llmwiki.git
cd ~/llmwiki
./setup.sh
```

セットアップは見つかったコーディングエージェントをすべて接続し、最後に次の手順を短く表示します。エージェントに任せる場合は、このフォルダで `claude`、`codex`、`opencode` のいずれかを起動し、次を貼り付けます。

```text
Read setup_text.md and install llmwiki for this machine and the coding agent I am currently using. Follow the file exactly, run the health checks, and tell me about any manual step that remains.
```

- **Claude CodeをVS Codeやデスクトップアプリだけで使う場合:** そこで一度開いてから `./setup.sh --harness claude` を実行します。
- **Codex:** 案内に従い `/hooks` でフックを確認・信頼してください。**OpenCode:** セットアップ後に一度再起動してください。
- **Windows:** Git Bashでセットアップします。WSL2はLinuxと同じです。
- 再現可能なインストールには、セットアップ前に [Releases](https://github.com/suwonleee/llmwiki/releases) のタグを選びます。

**プラグイン**（Claude Code 2.1.275以上。Codexと旧バージョンは [ガイド](GUIDE.ja.md#その他のインストール方法) を参照）:

```bash
claude plugin install llmwiki --marketplace suwonleee/llmwiki
```

**インストールなし:** [エージェント向け案内](AGENT-GUIDE.md) の英語ブロックを、プロジェクトの `AGENTS.md` に貼り付けます。Claude Codeでは `CLAUDE.md` にも1行必要で、方法は案内にあります。手順2は不要です。

### 2. プロジェクトで有効にする

- **フルインストール:** 次のコマンドを実行します。エージェントがセットアップした場合は、同じセッションで依頼してもかまいません。
- **プラグイン:** Claude Codeでプロジェクトを開き、`/wiki-doctor このプロジェクトでllmwikiを有効にして` と入力します。

```bash
~/.local/bin/llmwiki init /absolute/path/to/my-project
```

`llmwiki` だけで実行できるようにするコマンドは、セットアップの最後に1行で表示されます。ネイティブWindowsのPowerShellでは `bun <clone>/src/cli.ts init <repo>` を使います。

次に、`docs/wiki/` を、一緒に作られる `.gitignore`・`.gitattributes`・`.mailmap` とともにコミットします。これで、ほかのツールやチームメンバーも同じwikiを読めます。

### 3. いつもどおり作業する

プロジェクトで新しいセッションを始めます。メモはコミット時に残り、ページはエージェントが自分で探します。次のコマンドは、さらに使いたいときのためのものです。

| いつ | Claude Code / OpenCode | Codex |
|---|---|---|
| 詳しく残したいセッションの最後 | `/wiki-save` | `$wiki-save` |
| ときどき（バックログ・深い整理） | `/wiki-deep` | `$wiki-deep` |
| wikiに質問する | `/wiki-ask` | `$wiki-ask` |
| wikiがおかしいとき | `/wiki-doctor` | `$wiki-doctor` |
| クイズに答える | `/wiki-quiz` | `$wiki-quiz` |

wikiの知識を作成・変更・削除するのは、コミットするときか、保存を依頼したときだけです。エージェントのコミットには、依頼の有無にかかわらず10行以内のメモが一つ付くことがあり、diffで確認できます。保存の提案は書き込みの許可ではありません。メモが不要なら、wikiに触れないよう伝えるか、`LLMWIKI_SAVE_NUDGE=off` を設定します。

```bash
llmwiki status /absolute/path/to/my-project
llmwiki --help
llmwiki --version
```

各コマンドの説明は `llmwiki <command> --help` で見られます。[保存の流れと設定](GUIDE.ja.md#保存と検索)

## コスト

Claude Codeでの小規模な試験の値です。環境によって変わります。

| いつ | 増える量 |
|---|---|
| セッション開始 | 5ページのwikiで2.8KB、340ページのwikiで6.6KB |
| セッションの最初のコミット | 案内が1回、約700バイト。メモを書いたセッションでは出力が800〜900トークン、書くことがないセッションでは約200トークン増えました |
| エージェントがページを探すとき | 実際の依頼20件で、wikiがない場合より入力トークンが約6%増加 |
| バックグラウンド | `LLMWIKI_LLM_CMD` を設定しない限り、モデルの呼び出しなし |

測定方法と限界は [ガイド](GUIDE.ja.md#効果はあるのか) にあります。

## v0.16.0の変更点

- **コミットにメモが付きます。** v0.15.0は保存を依頼したときだけwikiに書いていましたが、依頼は忘れがちでした。
- **ページをテーマで探します。** 以前は単語が重なるだけでプロンプトごとにページを示し、大半は依頼と無関係でした。今はエージェントがタイトルからテーマを探します。
- **つまずきやすい点を減らしました。** エディタやデスクトップアプリが `PATH` にBunのない状態でエージェントを起動しても、フックが動きます。`claude` コマンドがなくてもClaude Codeにセットアップできます。プラグインは、更新で消えるフォルダにフックを結び付けません。

プラグインで `/wiki-doctor` を実行したことがある場合は、更新後にもう一度実行してください。[すべての変更](https://github.com/suwonleee/llmwiki/releases)

## 更新・アンインストール

更新は手動です。pull後にsetupを再実行して、デーモンとインストール済みOpenCodeプラグインを更新してください。その後OpenCodeを再起動します。

```bash
cd ~/llmwiki
git pull && ./setup.sh
```

```bash
claude plugin marketplace update llmwiki && claude plugin update llmwiki@llmwiki   # プラグイン
```

```bash
./setup.sh --uninstall
```

cloneを移動・削除する前にアンインストールしてください。プロジェクトのwikiは残ります。ローカルの実行状態も削除する場合だけ `--purge-data` を追加します。

## wikiの形式: OKF v0.2

wikiは [Open Knowledge Format v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format/blob/main/SPEC.md) に従います。型付きYAMLメタデータ、出典、相対Markdownリンク、フォルダ索引、日付別ログを備え、llmwikiの外でも読めます。v0.14.0より前のwikiは、利用者が選んだときだけ変換します。

```bash
llmwiki okf /path/to/project            # 変更を確認
llmwiki okf /path/to/project --commit   # 確認後に適用
llmwiki okf --bundle /path/to/project/docs/wiki  # バンドルを検証
```

## ドキュメント

- [ユーザーガイド](GUIDE.ja.md) — その他のインストール方法、設定、チーム利用、トラブル対応、測定結果。
- [エージェント向け案内](AGENT-GUIDE.md) — エンジンをインストールせずにwikiを使う方法（英語・韓国語）。
- [インストール詳細](../reference/INSTALLATION_FLOW.md) · [setup_text.md](../setup_text.md)
- [貢献](../CONTRIBUTING.md) · [Architecture](../ARCHITECTURE.md) · [Support](../SUPPORT.md)
- [プライバシー](../PRIVACY.md) · [ライセンス: Apache-2.0](../LICENSE)

エンジンの保存・検索はローカルで実行します。コーディングエージェントは自身のプロバイダー設定に従います。小規模な比較実験と開発者一人の実測値は、制約とともにガイドに記載しています。一般的な精度の保証ではありません。
