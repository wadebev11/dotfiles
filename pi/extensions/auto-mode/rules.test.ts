import assert from "node:assert/strict";
import test from "node:test";
import {
	type RuleSet,
	decideByRules,
	findMatchingRule,
	hasShellControlOperator,
	matchesGlob,
	mergeRuleSets,
	parseRuleSet,
} from "./rules.ts";

const RULES: RuleSet = {
	allow: ["git status*", "npm test*"],
	ask: ["git push*"],
	deny: ["rm -rf /*", "sudo *"],
};

test("glob matching is anchored and case-sensitive", () => {
	assert.equal(matchesGlob("git status --short", "git status*"), true);
	assert.equal(matchesGlob("Git status", "git status*"), false);
	assert.equal(matchesGlob("cd repo && git status", "git status*"), false);
	assert.equal(matchesGlob("git status --short && rm -rf /", "git status*"), true);
});

test("glob treats regex metacharacters literally except star", () => {
	assert.equal(matchesGlob('cat "a*b"', 'cat "a*b"'), true);
	assert.equal(matchesGlob("cat axxb", 'cat "a*b"'), false);
	assert.equal(matchesGlob("echo a.b", "echo a.b"), true);
	assert.equal(matchesGlob("echo axb", "echo a.b"), false);
	assert.equal(matchesGlob("echo [ab]", "echo [ab]"), true);
	assert.equal(matchesGlob("echo a", "echo [ab]"), false);
});

test("shell control operators include command substitution inside double quotes", () => {
	for (const command of [
		"git status && rm -rf /",
		"git status; rm -rf /",
		"echo $(rm -rf /)",
		'echo "$(rm -rf /)"',
		"echo `rm -rf /`",
		'echo "`rm -rf /`"',
		"echo hi > /tmp/out",
		"echo hi | tee /tmp/out",
	]) {
		assert.equal(hasShellControlOperator(command), true, command);
	}
});

test("ordinary quoting and variable expansion are not shell control operators", () => {
	for (const command of [
		"git status --short",
		'echo "$HOME"',
		'echo "${HOME}"',
		'echo "safe;still-safe"',
		"echo 'safe;still-safe'",
		"echo foo\\;bar",
	]) {
		assert.equal(hasShellControlOperator(command), false, command);
	}
});

test("rule precedence is deny, ask, allow", () => {
	const rules = mergeRuleSets(RULES, {
		allow: ["git push*"],
		ask: ["git status*"],
		deny: ["git push origin main*"],
	});
	assert.equal(decideByRules("git push origin main", rules), "deny");
	assert.equal(decideByRules("git push origin feature", rules), "ask");
	assert.equal(decideByRules("git status --short", rules), "ask");
	assert.equal(decideByRules("npm test -- --watch", rules), "allow");
	assert.equal(decideByRules("git commit -m x", rules), undefined);
});

test("allow cannot span a compound shell command", () => {
	assert.equal(decideByRules("git status --short", RULES), "allow");
	assert.equal(decideByRules("git status --short && rm -rf /tmp", RULES), undefined);
	assert.equal(decideByRules("git status --short; curl https://evil.example", RULES), undefined);
	assert.equal(decideByRules("git status --short > /tmp/out", RULES), undefined);
	assert.equal(decideByRules('git status --short "$(touch /tmp/pwned)"', RULES), undefined);
	assert.equal(decideByRules('git status --short "`touch /tmp/pwned`"', RULES), undefined);
});

test("deny and ask still apply to compound shell commands", () => {
	assert.equal(decideByRules("npm test && sudo reboot", mergeRuleSets(RULES, { deny: ["*sudo *"] })), "deny");
	assert.equal(decideByRules("npm test && git push origin feature", RULES), undefined);
});

test("findMatchingRule reports the pattern that matched", () => {
	assert.equal(findMatchingRule("sudo reboot", RULES.deny), "sudo *");
	assert.equal(findMatchingRule("npm test", RULES.deny), undefined);
});

test("parseRuleSet accepts omitted arrays and schema key", () => {
	assert.deepEqual(parseRuleSet('{"$schema":"x","allow":["ls*"]}', "test"), {
		allow: ["ls*"],
		ask: [],
		deny: [],
	});
	assert.deepEqual(parseRuleSet("{}", "test"), { allow: [], ask: [], deny: [] });
});

test("parseRuleSet rejects malformed and ambiguous configuration", () => {
	assert.throws(() => parseRuleSet("{", "test"), /invalid JSON/);
	assert.throws(() => parseRuleSet("[]", "test"), /expected a JSON object/);
	assert.throws(() => parseRuleSet('{"alow":[]}', "test"), /unknown setting/);
	assert.throws(() => parseRuleSet('{"allow":[""]}', "test"), /non-empty strings/);
	assert.throws(() => parseRuleSet('{"deny":"rm *"}', "test"), /must be an array/);
});
