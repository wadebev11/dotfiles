# Skill autocomplete

Completes Pi's already-loaded skill names in the middle of a prompt.

Type `/` followed by part of a skill name, then press Tab:

```text
please review this with /wcr<Tab>
→ please review this with wcodereview
```

The slash and query are completion syntax only; the inserted text is the plain skill name. The skill list comes from `pi.getCommands()` on each completion, so Pi remains responsible for skill discovery.

This does not force skill invocation. It adds a hint for Pi's normal automatic skill selection; explicit-only skills may need Pi's native `/skill:name` command.

Prompt-leading `/...` completion, file completion, and all other autocomplete behavior remain delegated to Pi.

## Setup

`setup.sh` links this directory into `~/.pi/agent/extensions/skill-autocomplete`.