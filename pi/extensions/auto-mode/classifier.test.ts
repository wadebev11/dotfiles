import assert from "node:assert/strict";
import test from "node:test";
import type { ClassifierResult } from "@earendil-works/pi-ai";
import {
	type ClassifierClient,
	CLASSIFIER_ALLOW_PROBABILITY_THRESHOLD,
	CLASSIFIER_CONFIDENCE_THRESHOLD,
	buildClassifierContext,
	formatProbabilities,
	reviewCommand,
	verdictFromClassifierResult,
} from "./classifier.ts";

function result(overrides: Partial<ClassifierResult>): ClassifierResult {
	return {
		api: "typesafe-system-one",
		provider: "openrouter",
		model: "cloudflare/clef-2",
		answers: {},
		stopReason: "stop",
		timestamp: 0,
		...overrides,
	};
}

function choice(choice: string, confidence: number, probabilities: Record<string, number>) {
	return result({ answers: { action: { type: "choice", choice, confidence, probabilities } } });
}

test("classifier context includes command and user requests but not tool output", () => {
	const context = buildClassifierContext({
		shell: "bash",
		command: "rm -rf ./dist",
		cwd: "/home/wade/project",
		recentUserRequests: ["clean the build output", "run the tests"],
	});
	assert.deepEqual(context.state, {
		shell: "bash",
		cwd: "/home/wade/project",
		command: "rm -rf ./dist",
		recentUserRequests: ["clean the build output", "run the tests"],
	});
	const question = context.questions.action;
	assert.equal(question.type, "choice");
	assert.match(question.instructions, /only source of user authorization/);
	assert.deepEqual(Object.keys(question.criteria), ["allow", "ask", "deny"]);
});

test("confident allow and deny verdicts are accepted", () => {
	const allow = verdictFromClassifierResult(
		choice("allow", 0.9, { allow: 0.92, ask: 0.05, deny: 0.03 }),
	);
	assert.deepEqual(allow, {
		decision: "allow",
		confident: true,
		probabilities: { allow: 0.92, ask: 0.05, deny: 0.03 },
	});

	const deny = verdictFromClassifierResult(
		choice("deny", 0.8, { allow: 0.02, ask: 0.08, deny: 0.9 }),
	);
	assert.equal(deny.decision, "deny");
	assert.equal(deny.confident, true);
});

test("allow requires both confidence and a strong allow probability", () => {
	const lowConfidence = verdictFromClassifierResult(
		choice("allow", CLASSIFIER_CONFIDENCE_THRESHOLD - 0.01, { allow: 0.95, ask: 0.05, deny: 0 }),
	);
	assert.equal(lowConfidence.confident, false);

	const weakAllow = verdictFromClassifierResult(
		choice("allow", 0.9, {
			allow: CLASSIFIER_ALLOW_PROBABILITY_THRESHOLD - 0.01,
			ask: 0.3,
			deny: 0,
		}),
	);
	assert.equal(weakAllow.confident, false);
});

test("ask remains valid even without the allow probability threshold", () => {
	const verdict = verdictFromClassifierResult(choice("ask", 0.9, { allow: 0.1, ask: 0.8, deny: 0.1 }));
	assert.equal(verdict.decision, "ask");
	assert.equal(verdict.confident, true);
});

test("errors and malformed answers fail closed to ask", () => {
	const errored = verdictFromClassifierResult(
		result({ stopReason: "error", errorMessage: "provider unavailable" }),
	);
	assert.deepEqual(errored, { decision: "ask", confident: false, error: "provider unavailable" });

	const invalidChoice = verdictFromClassifierResult(
		choice("sometimes", 1, { allow: 0, ask: 0, deny: 1 }),
	);
	assert.equal(invalidChoice.decision, "ask");
	assert.equal(invalidChoice.confident, false);

	const malformed = verdictFromClassifierResult(result({ answers: { action: { type: "bool" } as never } }));
	assert.deepEqual(malformed, {
		decision: "ask",
		confident: false,
		error: "Classifier returned an invalid answer",
	});
});

test("classifier exceptions become ask verdicts rather than escaping into the agent", async () => {
	const client = {
		async classify() {
			throw new Error("socket closed");
		},
	};
	const verdict = await reviewCommand(
		client,
		{ id: "x", provider: "x", api: "x" } as never,
		{ shell: "bash", command: "ls", cwd: "/tmp", recentUserRequests: [] },
	);
	assert.deepEqual(verdict, { decision: "ask", confident: false, error: "socket closed" });
});

test("every review requires zero data retention", async () => {
	let sentPayload: unknown;
	const client: ClassifierClient = {
		async classify(model, context, options) {
			sentPayload = await options?.onPayload?.({ model: model.id, ...context }, model);
			return choice("allow", 0.9, { allow: 0.92, ask: 0.05, deny: 0.03 });
		},
	};
	await reviewCommand(
		client,
		{ id: "cloudflare/clef-2", provider: "openrouter", api: "typesafe-system-one" } as never,
		{ shell: "bash", command: "ls", cwd: "/tmp", recentUserRequests: [] },
	);
	const { model, state, provider } = sentPayload as Record<string, unknown>;
	assert.equal(model, "cloudflare/clef-2");
	assert.equal((state as { command: string }).command, "ls");
	assert.deepEqual(provider, { zdr: true });
});

test("probability formatting is stable and readable", () => {
	assert.equal(formatProbabilities({ allow: 0.923, ask: 0.05, deny: 0.027 }), "allow=92%, ask=5%, deny=3%");
	assert.equal(formatProbabilities(undefined), "");
});
