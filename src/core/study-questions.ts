import { ambiguousChoices, arithmeticConflict, revealsKey } from "./study-evidence.ts";
import { claimsStudyResult } from "./teach-back.ts";

type Prompt = { question?: string; details?: string; explanation?: string };

export function checkChoices(input: Prompt & { options: { label: string }[] }, problems: string[]) {
	const labels = input.options.map(option => option.label);
	if ([input.question, input.explanation].some(value => value !== undefined && !value.trim())) {
		problems.push("Write a question and a nonempty explanation.");
	}
	if (!problems.length && ambiguousChoices(labels)) {
		problems.push("Give every option a distinct visible answer, including numeric equivalents.");
	}
}

export function checkReasoning(input: Prompt, answers: string[], problems: string[]) {
	if (!problems.length && input.question) {
		if (revealsKey(input.question) || revealsKey(input.details ?? "")) problems.push("Remove the answer key from the question.");
		if ([input.question, input.details ?? "", input.explanation ?? ""].some(claimsStudyResult)) {
			problems.push("Explain the reasoning without predicting a choice, grading the learner or awarding points.");
		}
		if (arithmeticConflict(input.question, answers, input.explanation)) {
			problems.push("Check the calculation against the answer and explanation before asking again.");
		}
	}
}

export function checkFreeResponse(input: Prompt & { correctAnswer: string }) {
	if (input.question !== undefined) {
		if (!input.question.trim()) return ["Write a nonempty free response question."];
		if ([input.question, input.details ?? ""].some(value => revealsKey(value) || claimsStudyResult(value))) {
			return ["Remove answer keys and claims about the learner from the prompt and instructions."];
		}
		if (arithmeticConflict(input.question, [input.correctAnswer])) return ["Check the calculation against the committed answer."];
	}
	return [];
}
