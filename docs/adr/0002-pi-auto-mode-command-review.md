# Pi Auto mode reviews shell commands with a decision model

Pi Auto mode intercepts `bash` and `powershell` tool calls and applies local allow/deny rules before sending ask-classified commands to Cloudflare Clef 2 through Pi's classifier API. We chose Clef 2 for its published decision quality, zero-data-retention guarantee, and predictable per-input-token pricing; we chose glob rules over Claude Code's shell-aware rule syntax because copying that parser would add complexity and silently broaden rules when it guessed wrong.

An allow rule never matches a command containing shell control operators, backticks, or command substitution. This prevents a broad allow such as `git status*` from silently approving `git status && rm -rf /tmp`. Deny and ask rules still see the whole command.

## Consequences

- Rules are whole-command, case-sensitive globs evaluated deny-first, then allow, then ask. Compound shell commands are not parsed.
- Auto mode is active when the extension loads and resets on for each session. Toggling it off is session-only: explicit allow/deny rules still apply, and everything else asks the user.
- Classifier failure, timeout, or low confidence never silently allows a command. It falls back to a user prompt, or blocks when no UI exists.
- An unanswered approval prompt expires after 10 seconds and blocks the command. Waiting indefinitely for a user who has walked away would stall the session; allowing on expiry would turn absence into authorization.
- The classifier receives the command, cwd, shell, and recent user-authored context. Tool output and file contents are excluded by default because they can carry prompt injection.
- Global and trusted-project rule files are merged, with deny taking precedence. Project rules are ignored until Pi reports the project as trusted.