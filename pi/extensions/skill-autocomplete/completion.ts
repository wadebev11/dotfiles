export interface SkillInfo {
	name: string;
	description?: string;
}

export interface CommandInfo {
	name: string;
	description?: string;
	source: string;
}

export interface SkillToken {
	query: string;
	prefix: string;
	start: number;
}

const SKILL_TOKEN_PATTERN = /(^|[\s([{<`])\/([a-z0-9-]*)$/;

export function skillsFromCommands(commands: CommandInfo[]): SkillInfo[] {
	const seen = new Set<string>();
	const skills: SkillInfo[] = [];

	for (const command of commands) {
		if (command.source !== "skill" || !command.name.startsWith("skill:")) continue;
		const name = command.name.slice("skill:".length);
		if (!name || seen.has(name)) continue;
		seen.add(name);
		skills.push({
			name,
			...(command.description ? { description: command.description } : {}),
		});
	}

	return skills;
}

export function extractSkillToken(textBeforeCursor: string): SkillToken | undefined {
	const match = SKILL_TOKEN_PATTERN.exec(textBeforeCursor);
	if (!match) return undefined;

	const query = match[2] ?? "";
	const prefix = `/${query}`;
	return {
		query,
		prefix,
		start: textBeforeCursor.length - prefix.length,
	};
}

/** Pi owns slash-command completion at the start of the first line. */
export function isPromptLeadingSlash(lines: string[], cursorLine: number, tokenStart: number): boolean {
	if (cursorLine !== 0) return false;
	return (lines[0] ?? "").slice(0, tokenStart).trim() === "";
}

/**
 * The mid-prompt skill token this extension owns, if the cursor is in one. Prompt-leading slash
 * commands belong to Pi (for example `/new`), so they stay out of our completion path.
 */
export function skillCompletionToken(
	lines: string[],
	cursorLine: number,
	cursorCol: number,
): SkillToken | undefined {
	const line = lines[cursorLine] ?? "";
	const token = extractSkillToken(line.slice(0, cursorCol));
	if (!token || isPromptLeadingSlash(lines, cursorLine, token.start)) return undefined;
	return token;
}

export function replaceSkillToken(
	lines: string[],
	cursorLine: number,
	cursorCol: number,
	value: string,
	prefix: string,
): { lines: string[]; cursorLine: number; cursorCol: number } {
	const line = lines[cursorLine] ?? "";
	const start = cursorCol - prefix.length;
	const nextLines = [...lines];
	nextLines[cursorLine] = line.slice(0, start) + value + line.slice(cursorCol);
	return {
		lines: nextLines,
		cursorLine,
		cursorCol: start + value.length,
	};
}