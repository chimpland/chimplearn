import { isInteractionElementVisible } from "./interaction-layers";

// Only Tab substitutes a notebook target. Citation insertion and paste
// still receive the native fields from the caller's original list.
export function notebookTabTargets(inputs: readonly HTMLElement[]) {
	return inputs.map(input => {
		const field = input.closest(".voice-field");
		if (!field) return input;
		return [
			field.querySelector<HTMLElement>(".voice-keyboard input"),
			field.querySelector<HTMLElement>(".voice-source"),
			field.querySelector<HTMLElement>(".cl-rows math-field, .cl-rows input[type=text]"),
			input,
			field.querySelector<HTMLElement>('[aria-label="Edit spoken lines"]'),
		].find(isInteractionElementVisible) ?? input;
	});
}
