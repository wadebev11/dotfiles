import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClassifierModel, ClassifierApi, Message } from "@earendil-works/pi-ai";
import {
	CONFIG_DIR_NAME,
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
	isToolCallEventType,
} from "@earendil-works/pi-coding-agent";
import { getKeybindings, matchesKey } from "@earendil-works/pi-tui";
import { ASK_TIMEOUT_MS, type AskBlock, askOutcome } from "./ask.ts";
import {
	CLASSIFIER_MODEL_ID,
	CLASSIFIER_PROVIDER,
	type ReviewVerdict,
	classifierTimeoutSignal,
	reviewCommand,
	verdictSummary,
} from "./classifier.ts";
import {
	EMPTY_RULES,
	type RuleDecision,
	type RuleSet,
	decideByRules,
	findMatchingRule,
	mergeRuleSets,
	parseRuleSet,
} from "./rules.ts";

const MAX_RECENT_USER_REQUESTS = 5;
const MAX_USER_REQUEST_CHARS = 2_000;
const ALLOW_AND_MARK_OVERLY_CAUTIOUS = "Allow once and mark overly cautious";
const OVERLY_CAUTIOUS_ENTRY = "auto-mode-overly-cautious";

interface LoadedRules {
	rules: RuleSet;
	error?: string;
}

function userText(message: Message): string | undefined {
	if (message.role !== "user" || "customType" in message) return undefined;
	const text =
		typeof message.content === "string"
			? message.content
			: message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
	const trimmed = text.trim();
	return trimmed ? trimmed.slice(0, MAX_USER_REQUEST_CHARS) : undefined;
}

function recentUserRequests(ctx: ExtensionContext): string[] {
	return ctx.sessionManager
		.getBranch()
		.flatMap((entry) => (entry.type === "message" ? [userText(entry.message as Message)] : []))
		.filter((text): text is string => text !== undefined)
		.slice(-MAX_RECENT_USER_REQUESTS);
}

async function readRulesFile(path: string): Promise<RuleSet | undefined> {
	try {
		return parseRuleSet(await readFile(path, "utf8"), path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
}

async function loadRules(ctx: ExtensionContext): Promise<LoadedRules> {
	const paths = [join(getAgentDir(), "auto-mode.json")];
	if (ctx.isProjectTrusted()) {
		paths.push(join(ctx.cwd, CONFIG_DIR_NAME, "auto-mode.json"));
	}

	try {
		const loaded = await Promise.all(paths.map((path) => readRulesFile(path)));
		const present = loaded.filter((rules): rules is RuleSet => rules !== undefined);
		return { rules: mergeRuleSets(...present) };
	} catch (error) {
		return { rules: EMPTY_RULES, error: error instanceof Error ? error.message : String(error) };
	}
}

function findClassifier(ctx: ExtensionContext): ClassifierModel<ClassifierApi> | undefined {
	const model = ctx.modelRegistry.getModelOfType("classifier", CLASSIFIER_PROVIDER, CLASSIFIER_MODEL_ID);
	return model && ctx.modelRegistry.hasConfiguredAuth(model) ? model : undefined;
}

function updateStatus(ctx: ExtensionContext, enabled: boolean): void {
	if (!ctx.hasUI) return;
	ctx.ui.setStatus("auto-mode", enabled ? "Auto mode: ON" : "Auto mode: OFF");
}

function matchingRule(command: string, rules: RuleSet, decision: RuleDecision): string | undefined {
	const patterns = decision === "deny" ? rules.deny : decision === "allow" ? rules.allow : rules.ask;
	return findMatchingRule(command, patterns);
}

async function askUser(
	ctx: ExtensionContext,
	command: string,
	note: string,
	onOverlyCautious?: (explanation?: string) => void,
): Promise<AskBlock | undefined> {
	if (!ctx.hasUI) {
		return { block: true, reason: `Auto mode: ${note}; no UI is available to approve the command` };
	}

	const choices = onOverlyCautious
		? ["Allow once", ALLOW_AND_MARK_OVERLY_CAUTIOUS, "Deny"]
		: ["Allow once", "Deny"];
	const title = `Auto mode: ${note}\n\n  ${command}\n\nAllow this command to run?`;

	// The select dialog has no highlight callback, so track its selection while listening for Tab.
	let highlightedIndex = 0;
	let tabPressed = false;
	let timedOut = false;
	const abort = new AbortController();
	const timeout = setTimeout(() => {
		timedOut = true;
		abort.abort();
	}, ASK_TIMEOUT_MS);
	const keybindings = getKeybindings();
	const unsubscribe = onOverlyCautious
		? ctx.ui.onTerminalInput((data) => {
				if (keybindings.matches(data, "tui.select.up") || data === "k") {
					highlightedIndex = Math.max(0, highlightedIndex - 1);
					return undefined;
				}
				if (keybindings.matches(data, "tui.select.down") || data === "j") {
					highlightedIndex = Math.min(choices.length - 1, highlightedIndex + 1);
					return undefined;
				}
				if (!matchesKey(data, "tab") || choices[highlightedIndex] !== ALLOW_AND_MARK_OVERLY_CAUTIOUS) {
					return undefined;
				}
				tabPressed = true;
				abort.abort();
				return { consume: true };
			})
		: undefined;

	let choice: string | undefined;
	try {
		choice = await ctx.ui.select(title, choices, {
			blockedKind: "permission",
			signal: abort.signal,
			timeout: ASK_TIMEOUT_MS,
		});
	} finally {
		clearTimeout(timeout);
		unsubscribe?.();
	}

	if (tabPressed) {
		const explanation = await ctx.ui.input("Why was Auto mode overly cautious?", "optional note", {
			timeout: ASK_TIMEOUT_MS,
		});
		onOverlyCautious?.(explanation?.trim() || undefined);
		return undefined;
	}
	if (choice === ALLOW_AND_MARK_OVERLY_CAUTIOUS) {
		onOverlyCautious?.();
		return undefined;
	}
	return askOutcome(choice, timedOut);
}

function reviewerNote(verdict: ReviewVerdict): string {
	return `Auto mode: ${verdict.decision} (${verdictSummary(verdict)})`;
}

function recordOverlyCautious(
	pi: ExtensionAPI,
	shell: string,
	command: string,
	cwd: string,
	verdict: ReviewVerdict,
	explanation?: string,
): void {
	pi.appendEntry(OVERLY_CAUTIOUS_ENTRY, { shell, command, cwd, verdict, explanation });
}

export default function autoModeExtension(pi: ExtensionAPI) {
	let autoModeEnabled = true;
	let loadedRules: LoadedRules = { rules: EMPTY_RULES };

	async function reviewToolCall(event: { toolName: string; input: Record<string, unknown> }, ctx: ExtensionContext) {
		if (event.toolName !== "bash" && event.toolName !== "powershell") return undefined;
		const command = event.input.command;
		if (typeof command !== "string" || !command.trim()) return undefined;

		const shell = event.toolName;
		const ruleDecision = decideByRules(command, loadedRules.rules);
		if (ruleDecision === "deny") {
			return {
				block: true,
				reason: `Auto mode: denied by rule "${matchingRule(command, loadedRules.rules, "deny") ?? "deny"}"`,
			};
		}
		if (ruleDecision === "allow") return undefined;
		if (!autoModeEnabled) {
			return askUser(ctx, command, ruleDecision === "ask" ? "explicit ask rule" : "no matching allow rule");
		}
		if (loadedRules.error) {
			return askUser(ctx, command, `rules could not be loaded: ${loadedRules.error}`);
		}

		const classifier = findClassifier(ctx);
		if (!classifier) {
			return askUser(
				ctx,
				command,
				`classifier ${CLASSIFIER_PROVIDER}/${CLASSIFIER_MODEL_ID} is not configured or has no credentials`,
			);
		}

		const { signal } = classifierTimeoutSignal(ctx.signal);
		const verdict = await reviewCommand(
			ctx.modelRegistry,
			classifier,
			{ shell, command, cwd: ctx.cwd, recentUserRequests: recentUserRequests(ctx) },
			signal,
		);

		if (verdict.decision === "deny" && verdict.confident) {
			return { block: true, reason: reviewerNote(verdict) };
		}
		if (verdict.decision === "allow" && verdict.confident) return undefined;
		return askUser(ctx, command, reviewerNote(verdict), (explanation) =>
			recordOverlyCautious(pi, shell, command, ctx.cwd, verdict, explanation),
		);
	}

	pi.on("session_start", async (_event, ctx) => {
		autoModeEnabled = true;
		loadedRules = await loadRules(ctx);
		updateStatus(ctx, autoModeEnabled);
		if (loadedRules.error && ctx.hasUI) {
			ctx.ui.notify(`Auto mode: ${loadedRules.error}`, "error");
		}
	});

	pi.on("tool_call", async (event, ctx) => {
		if (!isToolCallEventType("bash", event) && !isToolCallEventType("powershell", event)) return undefined;
		return reviewToolCall(event, ctx);
	});

	pi.registerCommand("auto-mode", {
		description: "Toggle Auto mode for this session (on at session start)",
		handler: async (_args, ctx) => {
			autoModeEnabled = !autoModeEnabled;
			updateStatus(ctx, autoModeEnabled);
			if (ctx.hasUI) {
				ctx.ui.notify(
					autoModeEnabled
						? "Auto mode ON: ask-classified commands go to the classifier"
						: "Auto mode OFF: commands not explicitly allowed or denied will ask you",
					"info",
				);
			}
		},
	});
}
