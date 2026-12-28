import assert from "node:assert/strict";
import test from "node:test";
import {
	extractSkillToken,
	isPromptLeadingSlash,
	replaceSkillToken,
	skillCompletionToken,
	skillsFromCommands,
} from "./completion.ts";

test("skills come from Pi's loaded skill commands only", () => {
	const skills = skillsFromCommands([
		{ name: "review", source: "extension" },
		{ name: "skill:wcodereview", description: "Review code", source: "skill" },
		{ name: "skill:wcommit", source: "skill" },
		{ name: "skill:wcodereview", source: "skill" },
	]);

	assert.deepEqual(skills, [
		{ name: "wcodereview", description: "Review code" },
		{ name: "wcommit" },
	]);
});

test("slash skill token is found at the cursor in prose", () => {
	assert.deepEqual(extractSkillToken("please review with /wcr"), {
		query: "wcr",
		prefix: "/wcr",
		start: 19,
	});
	assert.deepEqual(extractSkillToken("please review with /"), {
		query: "",
		prefix: "/",
		start: 19,
	});
});

test("slash skill token requires a token boundary", () => {
	assert.equal(extractSkillToken("src/wcr"), undefined);
	assert.equal(extractSkillToken("https://example.com/wcr"), undefined);
});

test("prompt-leading slash stays with Pi command completion", () => {
	const lines = ["/wcr"];
	const token = extractSkillToken("/wcr");
	assert.ok(token);
	assert.equal(isPromptLeadingSlash(lines, 0, token.start), true);

	const prose = ["please review /wcr"];
	assert.equal(isPromptLeadingSlash(prose, 0, 14), false);
	assert.equal(isPromptLeadingSlash(["first line", "/wcr"], 1, 0), false);
});

test("prompt-leading slash command completions stay with Pi", () => {
	assert.equal(skillCompletionToken(["/new"], 0, 4), undefined);
	assert.equal(skillCompletionToken(["/new"], 0, 2), undefined);
	assert.equal(skillCompletionToken(["  /wcr"], 0, 6), undefined);
});

test("mid-prompt skill tokens remain owned by the extension", () => {
	assert.deepEqual(skillCompletionToken(["please review /wcr"], 0, 18), {
		query: "wcr",
		prefix: "/wcr",
		start: 14,
	});
});

test("completion inserts the plain skill name and preserves following text", () => {
	const result = replaceSkillToken(["please review /wcr now"], 0, 18, "wcodereview", "/wcr");
	assert.deepEqual(result, {
		lines: ["please review wcodereview now"],
		cursorLine: 0,
		cursorCol: 25,
	});
});

test("completion works in later prompt lines and wrapper punctuation", () => {
	assert.deepEqual(replaceSkillToken(["first", "use `/wcr`"], 1, 9, "wcodereview", "/wcr"), {
		lines: ["first", "use `wcodereview`"],
		cursorLine: 1,
		cursorCol: 16,
	});
});