import assert from "node:assert/strict";
import test from "node:test";
import { ASK_TIMEOUT_MS, askOutcome } from "./ask.ts";

test("human approval waits ten seconds", () => {
	assert.equal(ASK_TIMEOUT_MS, 10_000);
});

test("allow once approves the command", () => {
	assert.equal(askOutcome("Allow once", false), undefined);
});

test("deny and dialog dismissal block the command", () => {
	assert.deepEqual(askOutcome("Deny", false), {
		block: true,
		reason: "Auto mode: command denied by user",
	});
	assert.deepEqual(askOutcome(undefined, false), {
		block: true,
		reason: "Auto mode: command denied by user",
	});
});

test("an expired approval blocks instead of allowing", () => {
	assert.deepEqual(askOutcome("Allow once", true), {
		block: true,
		reason: "Auto mode: no response within 10 seconds; command blocked",
	});
});
