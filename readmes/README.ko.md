<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
    <img src="../assets/banner.png" alt="Quiz_wiki" width="100%">
  </picture>
</p>

# llmwiki · Quiz_wiki

저장소 안의 위키 하나를 모든 코딩 에이전트가 함께 읽고 씁니다.

[English](../README.md) · **한국어** · [日本語](README.ja.md) · [中文](README.zh.md)

llmwiki는 프로젝트의 결정을 내 git 저장소의 `docs/wiki/` 폴더에 모읍니다. Claude Code·Codex·OpenCode가 이 폴더에 쓰고 이 폴더를 읽습니다. 다음 세션은 무엇을 왜 정했는지 알고 시작합니다. 도구는 하나만 써도 됩니다. 여러 개를 쓰면 같은 폴더를 함께 봅니다.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/flow-ko-dark.svg">
    <img src="../assets/flow-ko.svg" alt="에이전트가 커밋할 때 docs/wiki에 짧은 메모를 남긴다. 나중에 어떤 에이전트든 주제로 그 페이지를 찾아 예전 결정을 먼저 알려 준다." width="100%">
  </picture>
</p>

- **커밋할 때 저장:** 에이전트가 커밋하면 10줄 이내 메모를 함께 남길 수 있습니다. 새로 정한 규칙, 이유가 있는 선택, 다시 겪으면 안 되는 실패를 적습니다.
- **주제로 찾기:** 요청마다 에이전트가 페이지 제목을 찾아 주제에 맞는 1~3쪽만 읽습니다. 요청이 예전 결정과 어긋나면 먼저 알려 줍니다.
- **적은 비용:** 위키가 340쪽이어도 세션을 시작할 때 읽는 양은 7KB가 안 됩니다. [비용 보기](#비용)
- **직접 소유:** git에 들어가는 Markdown 파일이고 Open Knowledge Format(OKF v0.2)을 따릅니다. 저장과 검색은 내 컴퓨터의 Bun·SQLite로 합니다. 켜기 전에는 어떤 프로젝트에서도 동작하지 않습니다.
- **퀴즈:** `/wiki-quiz`가 내가 내린 결정을 문제로 내서 나도 기억하게 합니다.

## 설치 방법 고르기

| | 전체 설치 | 플러그인 | 설치 없이 |
|---|---|---|---|
| 쓸 수 있는 도구 | Claude Code, Codex, OpenCode | Claude Code, Codex | `AGENTS.md`를 읽는 에이전트 |
| 위키 읽기, 커밋 메모 | ✔ | ✔ | ✔ |
| `/wiki-save`, `/wiki-ask`, `/wiki-quiz` 등 | ✔ | ✔ | — |
| `llmwiki` 명령, 지난 세션 모아 두기 | ✔ | — | — |
| 필요한 것 | Git, [Bun](https://bun.sh) **1.2.21 이상** | Git, Bun **1.2.21 이상** | 없음 |

한 프로젝트에서 사람마다 다른 방법을 골라도 됩니다. 모두 같은 `docs/wiki/`를 씁니다.

## 빠른 시작

### 1. 설치

**전체 설치:**

```bash
cd ~
git clone https://github.com/suwonleee/llmwiki.git
cd ~/llmwiki
./setup.sh
```

설치 스크립트가 컴퓨터에 있는 코딩 에이전트를 찾아 모두 연결하고 마지막에 다음 할 일을 짧게 알려 줍니다. 에이전트에게 맡기려면 이 폴더에서 `claude`, `codex`, `opencode` 중 하나를 실행하고 아래 문장을 붙여 넣으세요.

```text
Read setup_text.md and install llmwiki for this machine and the coding agent I am currently using. Follow the file exactly, run the health checks, and tell me about any manual step that remains.
```

- **Claude Code를 VS Code나 데스크톱 앱에서만 쓴다면:** 그곳에서 한 번 연 다음 `./setup.sh --harness claude`를 실행하세요.
- **Codex:** 설치 안내에 따라 `/hooks`에서 훅을 확인하고 신뢰하세요. **OpenCode:** 설치 후 한 번 재시작하세요.
- **Windows:** Git Bash에서 설치하세요. WSL2는 Linux와 같습니다.
- 같은 버전을 재현하려면 설치 전에 [Releases](https://github.com/suwonleee/llmwiki/releases)에서 태그를 선택하세요.

**플러그인** (Claude Code 2.1.275 이상. Codex와 이전 버전은 [가이드](GUIDE.ko.md#다른-설치-방법) 참고):

```bash
claude plugin install llmwiki --marketplace suwonleee/llmwiki
```

**설치 없이:** [에이전트 안내문](AGENT-GUIDE.md#한국어)의 블록을 프로젝트의 `AGENTS.md`에 붙여 넣으세요. Claude Code는 `CLAUDE.md`에 한 줄이 더 필요하고 방법은 안내문에 있습니다. 2단계는 건너뛰세요.

### 2. 프로젝트에서 켜기

- **전체 설치:** 아래 명령을 실행하세요. 에이전트가 설치했다면 같은 세션에서 부탁해도 됩니다.
- **플러그인:** 프로젝트를 Claude Code로 열고 `/wiki-doctor 이 프로젝트에서 llmwiki를 켜줘`를 입력하세요.

```bash
~/.local/bin/llmwiki init /absolute/path/to/my-project
```

`llmwiki`만 입력해도 되게 하는 명령은 설치가 끝날 때 한 줄로 나옵니다. 네이티브 Windows의 PowerShell에서는 `bun <clone>/src/cli.ts init <repo>`를 사용하세요.

그다음 `docs/wiki/`를 함께 만들어진 `.gitignore`·`.gitattributes`·`.mailmap`과 커밋하세요. 그래야 다른 도구와 팀원도 같은 위키를 봅니다.

### 3. 평소처럼 작업하기

프로젝트에서 새 세션을 시작하세요. 메모는 커밋할 때 남고 페이지는 에이전트가 알아서 찾습니다. 아래 명령은 더 필요할 때만 쓰면 됩니다.

| 언제 | Claude Code / OpenCode | Codex |
|---|---|---|
| 자세히 남길 세션의 끝 | `/wiki-save` | `$wiki-save` |
| 가끔 (백로그·깊은 정리) | `/wiki-deep` | `$wiki-deep` |
| 위키에 질문 | `/wiki-ask` | `$wiki-ask` |
| 위키가 이상해 보일 때 | `/wiki-doctor` | `$wiki-doctor` |
| 퀴즈 풀기 | `/wiki-quiz` | `$wiki-quiz` |

위키 지식은 커밋할 때나 저장을 요청했을 때만 생성·수정·삭제합니다. 에이전트의 커밋에는 요청 여부와 관계없이 10줄 이내 메모가 하나 따라올 수 있고 diff에서 확인할 수 있습니다. 저장 힌트만으로 쓰기를 시작하지 않습니다. 메모를 원하지 않으면 위키를 건드리지 말라고 말하거나 `LLMWIKI_SAVE_NUDGE=off`를 설정하세요.

```bash
llmwiki status /absolute/path/to/my-project
llmwiki --help
llmwiki --version
```

명령별 설명은 `llmwiki <command> --help`로 봅니다. [저장 흐름과 설정 보기](GUIDE.ko.md#저장과-검색)

## 비용

Claude Code로 한 소규모 시험의 수치입니다. 환경에 따라 달라집니다.

| 언제 | 늘어나는 양 |
|---|---|
| 세션 시작 | 5쪽짜리 위키에서 2.8KB, 340쪽짜리 위키에서 6.6KB |
| 세션의 첫 커밋 | 안내 한 번, 약 700바이트. 메모를 쓴 세션은 출력이 800~900토큰 늘었고 남길 것이 없던 세션은 약 200토큰 늘었습니다 |
| 에이전트가 페이지를 찾을 때 | 실제 요청 20개에서 위키가 없을 때보다 입력 토큰 약 6% 증가 |
| 백그라운드 | `LLMWIKI_LLM_CMD`를 설정하지 않으면 모델 호출 없음 |

측정 방법과 한계는 [가이드](GUIDE.ko.md#효과가-있나)에 있습니다.

## v0.16.0에서 달라진 점

- **커밋에 메모가 함께 들어갑니다.** v0.15.0은 저장을 요청할 때만 위키에 썼는데 요청을 잊기 쉬웠습니다.
- **페이지를 주제로 찾습니다.** 전에는 단어가 겹치면 프롬프트마다 페이지를 보여 줬는데 대부분 요청과 무관했습니다. 이제 에이전트가 제목에서 주제를 찾습니다.
- **설치하다 막히는 경우를 줄였습니다.** 편집기나 데스크톱 앱이 `PATH`에 Bun 없이 에이전트를 띄워도 훅이 동작합니다. `claude` 명령이 없어도 Claude Code에 설치됩니다. 플러그인은 업데이트하면 사라지는 폴더에 훅을 연결하지 않습니다.

플러그인을 쓰면서 `/wiki-doctor`를 실행한 적이 있다면 업데이트한 뒤 한 번 더 실행하세요. [전체 변경 사항](https://github.com/suwonleee/llmwiki/releases)

## 업데이트·제거

업데이트는 수동입니다. 코드를 받은 뒤 setup을 다시 실행해야 데몬과 설치된 OpenCode 플러그인도 갱신됩니다. OpenCode는 이후 재시작하세요.

```bash
cd ~/llmwiki
git pull && ./setup.sh
```

```bash
claude plugin marketplace update llmwiki && claude plugin update llmwiki@llmwiki   # 플러그인
```

```bash
./setup.sh --uninstall
```

clone을 옮기거나 지우기 전에 제거하세요. 프로젝트의 위키 파일은 남습니다. 로컬 실행 데이터까지 지우려면 `--purge-data`를 추가합니다.

## 위키 형식: OKF v0.2

위키는 [Open Knowledge Format v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format/blob/main/SPEC.md)를 따릅니다. 타입이 있는 YAML 메타데이터, 출처, 상대 Markdown 링크, 폴더별 인덱스와 날짜별 로그를 갖춰 llmwiki 밖에서도 읽을 수 있습니다. v0.14.0 이전에 만든 위키는 사용자가 선택할 때만 변환합니다.

```bash
llmwiki okf /path/to/project            # 변경 미리보기
llmwiki okf /path/to/project --commit   # 검토 후 적용
llmwiki okf --bundle /path/to/project/docs/wiki  # 번들 형식 검사
```

## 더 알아보기

- [사용 가이드](GUIDE.ko.md) — 다른 설치 방법, 설정, 팀 사용, 문제 해결, 측정 결과.
- [에이전트 안내문](AGENT-GUIDE.md#한국어) — 엔진을 설치하지 않고 위키를 쓰는 방법.
- [설치 상세](../reference/INSTALLATION_FLOW.md) · [setup_text.md](../setup_text.md)
- [기여 안내](../CONTRIBUTING.md) · [Architecture](../ARCHITECTURE.md) · [Support](../SUPPORT.md)
- [개인정보](../PRIVACY.md) · [라이선스: Apache-2.0](../LICENSE)

엔진의 저장·검색은 로컬에서 실행합니다. 코딩 에이전트는 자체 제공자 설정을 따릅니다. 소규모 통제 실험과 개발자 한 명의 실사용 측정은 한계와 함께 가이드에 정리했습니다. 일반적인 정확도를 보장하는 수치는 아닙니다.
