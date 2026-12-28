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
): Promise<{ block: boolean; reason: string } | undefined> {
	if (!ctx.hasUI) {
		return { block: true, reason: `Auto mode: ${note}; no UI is available to approve the command` };
	}

	const choice = await ctx.ui.select(
		`Auto mode: ${note}\n\n  ${command}\n\nAllow this command to run?`,
		["Allow once", "Deny"],
		{ blockedKind: "permission" },
	);
	if (choice === "Allow once") return undefined;
	return { block: true, reason: "Auto mode: command denied by user" };
}

function reviewerNote(verdict: ReviewVerdict): string {
	return `Auto mode: ${verdict.decision} (${verdictSummary(verdict)})`;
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
		return askUser(ctx, command, reviewerNote(verdict));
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
