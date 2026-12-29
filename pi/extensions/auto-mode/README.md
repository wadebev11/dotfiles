# Pi Auto mode

Reviews shell commands before Pi executes them. Commands matching an explicit `allow` rule run without review, commands matching `deny` are blocked, and everything else goes to Cloudflare Clef 2 through OpenRouter. The classifier returns allow, deny, or ask; ask falls back to a human prompt.

## Setup

`setup.sh` links this directory into `~/.pi/agent/extensions/auto-mode`.

Configure an OpenRouter credential through `/login` or `OPENROUTER_API_KEY`, and add credits to the OpenRouter account. Auto mode uses `cloudflare/clef-2`.

Every request sets `provider.zdr`, so OpenRouter only routes it to zero-data-retention endpoints. Also select **ZDR only** in the [OpenRouter privacy settings](https://openrouter.ai/settings/privacy): the per-request flag alone still permits "Safety Retention" endpoints when the account allows them. Leave **Verified ZDR only** off; Clef 2's only provider is not verified, so that setting blocks every review.

Add rules to:

- `~/.pi/agent/auto-mode.json` — all projects
- `.pi/auto-mode.json` — this project, only after Pi trusts it

Both files are optional. With no rules, every shell command goes to the classifier.

```json
{
  "allow": ["ls*", "pwd", "git status*", "git diff*", "npm test*"],
  "ask": ["git push*"],
  "deny": ["sudo *", "rm -rf /*", "git push origin main*"]
}
```

## Rules

Rules are case-sensitive globs over the whole command. `*` matches any characters, including spaces; all other regex characters are literal. Do not include a trailing `:*` as Claude Code does.

Precedence is `deny`, then `ask`, then `allow`, across the merged global and project rules.

To keep explicit allows from bypassing review on compound shell expressions, an `allow` rule only matches commands without unquoted control operators (`;`, `&&`, `||`, `|`, redirects, subshells), backticks, or `$(...)`. Command substitution inside double quotes is detected too. Commands with those constructs fall through to the classifier or an ask rule.

Deny and ask rules still inspect the entire command, but a glob must match the whole command. For example, `sudo *` does not match `npm test && sudo reboot`; rely on the classifier for compound commands.

## Toggle

Run `/auto-mode` to toggle Auto mode for the current session. It starts ON for each session.

While OFF, explicit allow and deny rules still apply. Every other command asks for approval in interactive modes and is blocked when no UI is available.

Approval prompts wait 10 seconds for an answer. If the prompt expires, the command is blocked rather than allowed; the timeout reason is returned to the agent so it can continue without the command.

## Classifier behavior

The classifier receives the shell, working directory, command, and recent user-authored requests. It does not receive tool output or file contents by default.

Failures, invalid answers, low confidence, and `ask` results fall back to a human prompt. Non-interactive modes block those commands. A 10-second timeout applies to each review and to each approval prompt.

This is a heuristic guardrail, not a security boundary. Review sensitive commands yourself and restrict what Pi can access.