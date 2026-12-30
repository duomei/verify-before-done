# verify-before-done

**No Proof, No Done.** Make an AI coding agent demonstrate that a fix works and leave a check that catches the same bug next time.

[中文说明](#中文说明) · [English](#english) · [Install / 安装](#install) · [CLI](references/guard-config.md) · [MIT](LICENSE)

## 中文说明

AI 说“修好了”，但打开页面还是白屏。今天修掉的重复计分，下次改版又出现了。
这个 Skill 要求 Agent 给出可复查的结果，并把容易复发的错误留成项目里的回归检查。

例如，用户反馈“快速点两次提交，会加两次分”。一次有证据的修复应该能回答三个问题。

1. 修改前，能否让同一次提交产生两条计分记录？
2. 修改后，用相同输入重试，是否只产生一条记录，且总分正确？
3. 下次有人改动计分逻辑，哪个测试会提醒他？

**Map → Build → Prove → Guard** 包括理解影响范围、复现和修复根因、实际运行、保留回归检查。
新增检查后还要重新验证。简单修改用 Lite，常规开发用 Standard，上线验收用 Strict。
Skill 指导 Agent 做决策。配套 Node.js 脚本负责静态规则、必需文件和经授权的项目命令。
浏览器操作、构建和业务验收仍需 Agent 使用项目实际可用的工具完成。

安装后可以在 Codex 中明确调用，例如：

> $verify-before-done 修复重复计分。请用同一组输入证明修复前会失败、修复后会通过，并说明哪些环境没有验证。

只读审查不会要求创建 `.verify/`。要把验收习惯带给整个团队，可以选择初始化项目模板。
初始规则面向 JS、TS 和网页项目。Java 后端等项目应配置自己的文件、规则与测试。
详见[后端验收清单](references/verification-backend.md)。

## English

Use this skill to reproduce a failure, verify a feature from its real entry point and
retain a regression check. Lite fits a small edit, Standard covers a normal implementation,
and Strict adds release-level regression and failure-path checks.

For example, ask the agent to reproduce a double credit, verify one durable credit after
a retry, and keep a regression test. The delivery should say what ran, what changed and
what remains unverified. The CLI can check files and patterns and run reviewed commands.
Browser checks and business assertions still require the corresponding tools and tests.

Invoke `$verify-before-done` explicitly in Codex or `/verify-before-done` in Claude Code.
Automatic selection depends on the host. The skill can be used without adding project files.

## Install

请使用 Node.js 22.20+ 或 24.8+ 的受维护版本，无需安装 npm 依赖。
Use a maintained Node.js release with stable `path.matchesGlob`, such as Node.js 24.8+.
The following commands use a POSIX shell. Start in the extracted skill directory.
Point `PROJECT` at an existing project, then choose one destination.

| Scope / 范围 | Destination / 安装位置 |
| --- | --- |
| Codex project | `$PROJECT/.agents/skills/verify-before-done` |
| Codex user | `$HOME/.agents/skills/verify-before-done` |
| Antigravity project | `$PROJECT/.agents/skills/verify-before-done` |
| Antigravity user | `$HOME/.gemini/config/skills/verify-before-done` |
| Cursor project | `$PROJECT/.cursor/skills/verify-before-done` |
| Cursor user | `$HOME/.cursor/skills/verify-before-done` |
| Claude Code project | `$PROJECT/.claude/skills/verify-before-done` |
| Claude Code user | `$HOME/.claude/skills/verify-before-done` |

```sh
PROJECT="/path/to/your-project"
SKILL_DIR="$PROJECT/.agents/skills/verify-before-done"

# Fresh install only. Choose another path above for a different host or scope.
test -d "$PROJECT" && test ! -e "$SKILL_DIR" &&
  mkdir -p "$SKILL_DIR" &&
  cp -R SKILL.md scripts references resources LICENSE "$SKILL_DIR/"
```

Codex 和 Antigravity 在同一项目中可以共用一份安装。首次安装请修改上面的项目路径。已有安装时请先检查本地改动，避免混用不同版本的脚本。
For upgrades, review local changes and replace the skill as a unit. Keep the target project's
`.verify/` files. Merge new template rules deliberately. An existing config is preserved.

## Quick start / 快速上手

```sh
# Optional project setup / 可选，补齐项目模板
node "$SKILL_DIR/scripts/init_verify.mjs" "$PROJECT"

# Static checks / 静态检查
node "$SKILL_DIR/scripts/check_guards.mjs" "$PROJECT" --strict --json

# Preview only / 仅预览，退出码为 3
node "$SKILL_DIR/scripts/check_guards.mjs" "$PROJECT" --dry-run
```

| Exit | Meaning | 含义 |
| --- | --- | --- |
| 0 | Passed under current policy | 已按当前规则通过，非严格模式可能有警告 |
| 1 | Failed | 存在错误，或严格模式下有警告 |
| 2 | Invalid input | 参数或配置错误 |
| 3 | Incomplete or preview only | 没有适用检查、检查受阻，或仅预览 |

**执行前先审查。** 自定义命令默认关闭。只有在信任项目、核对命令及其引用的脚本并获准运行后，
才使用 `--allow-commands`。该选项会以当前用户的权限运行项目 Shell 命令。不要对陌生 PR 自动开启。
从旧版本升级时，请为每条规则和命令添加唯一的 `id`，并检查 CI 对退出码的处理。

**Review before execution.** Configured commands are blocked until you choose
`--allow-commands`. They run in the project shell with your permissions. Never enable them
automatically on untrusted changes. Use a trusted copy of the runner and a separate
`--config` for baseline comparisons. Existing rules and commands require unique IDs.
Check the [configuration and trust guide](references/guard-config.md) for examples,
coverage limits, CLI flags and the JSON contract.

## Development

Run from the full source directory. Tests use temporary fixtures and Node's built-in test runner.

```sh
node --test tests/guards.test.mjs
node scripts/check_guards.mjs . --strict
```

The [verification protocol](references/verification-protocol.md) covers web, mobile, backend,
CLI, media and data workflows. See the [regression playbook](references/bug-to-guard-playbook.md)
for instructions on turning a bug into a reusable check.

## Inspiration & credits

Inspired by Lauren Tan (`@poteto`) and the proof-driven engineering practices around
verification maps, automated guards and persistent agent lessons
(`verification-skill-example`, `brainmaxxing`, `how`).

Released under the [MIT License](LICENSE).
