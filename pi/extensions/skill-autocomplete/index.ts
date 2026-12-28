import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	type AutocompleteItem,
	type AutocompleteProvider,
	type AutocompleteSuggestions,
	fuzzyFilter,
} from "@earendil-works/pi-tui";
import {
	type SkillInfo,
	extractSkillToken,
	isPromptLeadingSlash,
	replaceSkillToken,
	skillsFromCommands,
} from "./completion.ts";

function getSkills(pi: ExtensionAPI): SkillInfo[] {
	return skillsFromCommands(pi.getCommands());
}

function matchingSkillItems(skills: SkillInfo[], query: string): AutocompleteItem[] {
	return fuzzyFilter(skills, query, (skill) => skill.name).map((skill) => ({
		value: skill.name,
		label: skill.name,
		...(skill.description ? { description: skill.description } : {}),
	}));
}

function createSkillAutocompleteProvider(
	current: AutocompleteProvider,
	getLoadedSkills: () => SkillInfo[],
): AutocompleteProvider {
	return {
		async getSuggestions(
			lines,
			cursorLine,
			cursorCol,
			options,
		): Promise<AutocompleteSuggestions | null> {
			const line = lines[cursorLine] ?? "";
			const token = extractSkillToken(line.slice(0, cursorCol));
			if (!token || isPromptLeadingSlash(lines, cursorLine, token.start)) {
				return current.getSuggestions(lines, cursorLine, cursorCol, options);
			}

			const items = matchingSkillItems(getLoadedSkills(), token.query);
			if (items.length === 0) {
				return current.getSuggestions(lines, cursorLine, cursorCol, options);
			}

			return {
				prefix: token.prefix,
				items,
			};
		},

		applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
			const line = lines[cursorLine] ?? "";
			if (cursorCol < prefix.length || !line.slice(0, cursorCol).endsWith(prefix)) {
				return current.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
			}
			return replaceSkillToken(lines, cursorLine, cursorCol, item.value, prefix);
		},

		shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
			const line = lines[cursorLine] ?? "";
			const token = extractSkillToken(line.slice(0, cursorCol));
			if (token && !isPromptLeadingSlash(lines, cursorLine, token.start)) {
				return true;
			}
			return current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true;
		},
	};
}

export default function skillAutocompleteExtension(pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.addAutocompleteProvider((current) =>
			createSkillAutocompleteProvider(current, () => getSkills(pi)),
		);
	});
}