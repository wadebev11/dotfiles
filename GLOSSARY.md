# Dotfiles

Scripts that configure a machine's shell, editor, and AI tooling from this repo, re-runnable without piling up duplicates.

## Language

**Managed block**:
The region of an rc file that `setup.sh` owns, fenced by a begin marker and an end marker. Everything outside it belongs to the user.

**Begin marker / End marker**:
The comment lines that fence a managed block. "Opening" and "closing" are used interchangeably with begin and end.

**Corrupt managed block**:
A managed block whose markers are unpaired, duplicated, or in the wrong order. `setup.sh` refuses to touch the file and leaves repair to the user.

**Auto mode**:
The Pi extension that reviews shell commands before they execute instead of relying only on fixed permission prompts.

**Allow / Ask / Deny**:
The three outcomes of a shell-command permission rule. Allow executes without classifier review; deny blocks; ask sends the command to the classifier. Commands matching no rule are ask.

**Classifier**:
The decision model Auto mode uses to review ask-classified shell commands.
