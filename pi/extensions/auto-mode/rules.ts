export type RuleDecision = "allow" | "ask" | "deny";

export interface RuleSet {
	allow: string[];
	ask: string[];
	deny: string[];
}

export const EMPTY_RULES: RuleSet = { allow: [], ask: [], deny: [] };

const RULE_KEYS = ["allow", "ask", "deny"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseRuleSet(json: string, source: string): RuleSet {
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch (error) {
		throw new Error(`${source}: invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!isRecord(parsed)) {
		throw new Error(`${source}: expected a JSON object with allow, ask, and deny arrays`);
	}

	const unknownKeys = Object.keys(parsed).filter(
		(key) => key !== "$schema" && !RULE_KEYS.includes(key as (typeof RULE_KEYS)[number]),
	);
	if (unknownKeys.length > 0) {
		throw new Error(`${source}: unknown setting(s): ${unknownKeys.join(", ")}`);
	}

	const rules: RuleSet = { allow: [], ask: [], deny: [] };
	for (const key of RULE_KEYS) {
		const value = parsed[key];
		if (value === undefined) continue;
		if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || entry.length === 0)) {
			throw new Error(`${source}: "${key}" must be an array of non-empty strings`);
		}
		rules[key] = [...value];
	}
	return rules;
}

export function mergeRuleSets(...ruleSets: RuleSet[]): RuleSet {
	return {
		allow: ruleSets.flatMap((rules) => rules.allow),
		ask: ruleSets.flatMap((rules) => rules.ask),
		deny: ruleSets.flatMap((rules) => rules.deny),
	};
}

function globToRegExp(glob: string): RegExp {
	const escaped = glob.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&").replace(/\\\*/g, "[\\s\\S]*");
	return new RegExp(`^${escaped}$`);
}

export function matchesGlob(command: string, glob: string): boolean {
	return globToRegExp(glob).test(command);
}

function matchesAny(command: string, patterns: string[]): boolean {
	return patterns.some((pattern) => matchesGlob(command, pattern));
}

export function findMatchingRule(command: string, patterns: string[]): string | undefined {
	return patterns.find((pattern) => matchesGlob(command, pattern));
}

// Allows are intentionally conservative: unquoted shell control syntax or command
// substitution sends the command to the classifier instead of letting a broad allow
// glob span a compound command. Quotes do not make $() or backticks inert.
export function hasShellControlOperator(command: string): boolean {
	let quote: "single" | "double" | undefined;

	for (let index = 0; index < command.length; index += 1) {
		const char = command[index];
		const next = command[index + 1];

		if (char === "\\" && quote !== "single") {
			index += 1;
			continue;
		}
		if (char === "`" || (char === "$" && next === "(")) return true;
		if (quote === "single") {
			if (char === "'") quote = undefined;
			continue;
		}
		if (quote === "double") {
			if (char === '"') quote = undefined;
			continue;
		}
		if (char === "'") {
			quote = "single";
			continue;
		}
		if (char === '"') {
			quote = "double";
			continue;
		}
		if (char === "\n" || char === ";" || char === "&" || char === "|" || char === "<" || char === ">") {
			return true;
		}
		if (char === "(" || char === ")") return true;
	}
	return false;
}

export function decideByRules(command: string, rules: RuleSet): RuleDecision | undefined {
	if (matchesAny(command, rules.deny)) return "deny";
	if (matchesAny(command, rules.ask)) return "ask";
	if (!hasShellControlOperator(command) && matchesAny(command, rules.allow)) return "allow";
	return undefined;
}

export function isRuleDecision(value: string): value is RuleDecision {
	return value === "allow" || value === "ask" || value === "deny";
}
