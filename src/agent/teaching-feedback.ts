import type { AgentMessage, BeforeToolCallContext, AfterToolCallContext } from "@earendil-works/pi-agent-core";
import { QUESTION_TOOLS } from "../core/pending.ts";
import { sendToUserText, SEND_TO_USER_TOOL } from "../core/native-messages.ts";
import type { QuestionAnswerData } from "../core/question-core.ts";

// Do not try to grade the tutor. Reject only an empty turn or a bare verdict.
function hasFeedback(text: string) {
	const value = text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'")
		.replace(/[\p{Cf}*_]/gu, "").replace(/[.,:;!?…—–\s-]+/g, " ").trim();
	if (!value) return false;
	const verdict = value.replace(/(?:^| )(?:try again|next question|give it another try)$/, "")
		.replace(/^(?:that's|that is|you're|you are) /, "");
	return !!verdict && !/^(?:wrong|incorrect|not quite(?: right)?|not right|not correct|no|nope|almost|close|yes|right|correct|exactly|good job)$/.test(verdict) &&
		!/^(?:the )?(?:correct )?answer (?:is|was) (?:option )?[a-z]$/.test(verdict);
}

// Look back only to the last learner input. Tool errors, scaffolding and
// private thinking cannot stand in for an explanation after a missed check.
function needsReteaching(messages: readonly AgentMessage[]) {
	const delivered = new Set<string>();
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (message.role === "user") return false;
		if (message.role === "assistant" && message.stopReason !== "aborted" && message.stopReason !== "error" &&
			message.content.some(block => block.type === "text" ? hasFeedback(block.text) :
				block.type === "toolCall" && delivered.has(block.id) && hasFeedback(sendToUserText(block) ?? ""))) return false;
		if (message.role !== "toolResult" || message.isError) continue;
		if (message.toolName === SEND_TO_USER_TOOL) delivered.add(message.toolCallId);
		if (!(QUESTION_TOOLS as readonly string[]).includes(message.toolName)) continue;
		const answer = message.details as Partial<QuestionAnswerData> | undefined;
		return message.toolName === "quiz" && answer?.kind === "quiz" && !answer.dismissed &&
			answer.questionType !== "predict" && (answer.correct === false || answer.dontKnow === true);
	}
	return false;
}

export function teachingFeedback() {
	const delivered = new WeakSet<object>();
	const rejected = new WeakSet<object>();
	let silentRetries = 0;
	return {
		delivered(context: AfterToolCallContext) {
			const prose = sendToUserText(context.toolCall);
			if (!context.isError && !context.result.isError && prose && hasFeedback(prose)) delivered.add(context.assistantMessage);
		},
		check(context: BeforeToolCallContext) {
			const { toolCall, assistantMessage } = context;
			if ((toolCall.name !== "quiz" && toolCall.name !== "explain") ||
				delivered.has(assistantMessage) || !needsReteaching(context.context.messages)) return;
			if (!rejected.has(assistantMessage)) {
				rejected.add(assistantMessage);
				silentRetries++;
			}
			return { block: true, terminate: silentRetries >= 2,
				reason: "Explain the first missing step to the learner. Show a worked correction before asking a short check on that step." };
		},
		stop: (message: object) => silentRetries >= 2 && rejected.has(message),
	};
}
