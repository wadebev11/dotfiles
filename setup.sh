#!/bin/bash

set -e

DOTFILES="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AIDEV="$DOTFILES/aidev"
source "$DOTFILES/lib.sh"

git config --global push.autoSetupRemote True
git config --global remote.origin.prune True
git config --global core.editor "vim"
git config --global user.name "Wade Beveridge"
git config --global user.email wadebev11@gmail.com

git config --global alias.branch-name "!git rev-parse --abbrev-ref HEAD"
git config --global alias.st "status"
git config --global alias.branch-rename '!f() { old=$(git branch-name); git branch -m "$1" && git push -u origin "$1":"$1" && git push origin :"$old"; }; f'
git config --global alias.originreset '!git fetch; git reset --hard origin/$(git branch-name)'
git config --global alias.origindiff '!git fetch; git diff origin/$(git branch-name)'
git config --global alias.localprune '!git fetch --prune && git branch -v | grep "\[gone\]" | awk '\''{print $1}'\'' | xargs -r git branch -D'

# set up git hooks for this dotfiles repo
git -C "$DOTFILES" config core.hooksPath hooks

write_block ~/.config/git/ignore '#' << 'EOF'
**/.claude/settings.local.json
GLOSSARY.md
GLOSSARY-MAP.md
EOF

echo "git configuration finished"

write_block ~/.bashrc '#' << 'EOF'
# enable vim navigation of command line
set -o vi
alias xit=exit
EOF

write_block ~/.vimrc '"' << 'EOF'
set hlsearch
set number
set display=lastline
EOF

write_block ~/.tmux.conf '#' << 'EOF'
set -g mouse on
EOF

link_dotfile "$AIDEV/AGENTS.md" ~/.claude/CLAUDE.md
link_dotfile "$AIDEV/AGENTS.md" ~/.config/opencode/AGENTS.md

if [ -L ~/.claude/skills ]; then
  rm ~/.claude/skills
  echo "removed old whole-directory symlink at ~/.claude/skills"
fi
mkdir -p ~/.claude/skills
for skill_dir in "$AIDEV"/skills/*/; do
  skill_name="$(basename "$skill_dir")"
  link_dotfile "$AIDEV/skills/$skill_name" ~/.claude/skills/"$skill_name"
done

if [ -L ~/.agents/skills ]; then
  rm ~/.agents/skills
  echo "removed old whole-directory symlink at ~/.agents/skills"
fi
mkdir -p ~/.agents/skills
for skill_dir in "$AIDEV"/skills/*/; do
  skill_name="$(basename "$skill_dir")"
  link_dotfile "$AIDEV/skills/$skill_name" ~/.agents/skills/"$skill_name"
done

link_dotfile "$DOTFILES/pi/extensions/auto-mode" ~/.pi/agent/extensions/auto-mode
link_dotfile "$DOTFILES/pi/extensions/skill-autocomplete" ~/.pi/agent/extensions/skill-autocomplete

echo "aidev symlinks finished"
