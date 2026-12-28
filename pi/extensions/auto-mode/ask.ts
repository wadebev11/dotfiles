export const ASK_TIMEOUT_MS = 10_000;

export interface AskBlock {
	block: boolean;
	reason: string;
}

export function askOutcome(choice: string | undefined, timedOut: boolean): AskBlock | undefined {
	if (timedOut) {
		return {
			block: true,
			reason: `Auto mode: no response within ${ASK_TIMEOUT_MS / 1_000} seconds; command blocked`,
		};
	}
	if (choice === "Allow once") return undefined;
	return { block: true, reason: "Auto mode: command denied by user" };
}
