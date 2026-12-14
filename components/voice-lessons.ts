import type { ChatListItem } from "@/src/core";

type Lesson = Pick<ChatListItem, "id" | "title" | "updatedAt">;
const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const requestWords = (text: string) => normalize(text)
	.replace(/^(?:all right |alright |okay |ok |hey |so )?(?:let s |lets |can we |could we |please )?(?=resume |continue |open |pick up )/, "")
	.replace(/ please$/, "");
const resumeLast = /^(?:(?:resume|continue|open) (?:(?:my|our|the) )?(?:(?:latest|last|previous) )?(?:lesson|session)|pick up where (?:i|we) left off)$/;

export async function recentLessons(signal: AbortSignal): Promise<Lesson[]> {
	const response = await fetch("/api/chats", { cache: "no-store", signal });
	if (!response.ok) throw new Error("Lessons unavailable");
	const { chats } = await response.json() as { chats: ChatListItem[] };
	return chats.filter(({ id, title }) => /^[\w-]+$/.test(id) && typeof title === "string")
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// Match against saved lesson titles only. Never derive a route from speech.
export function lessonRequest(raw: string, lessons: readonly Lesson[]) {
	const words = requestWords(raw);
	const rank = words.match(/^(?:open|resume|continue) (?:lesson|session) (one|two|three|[1-3])$/);
	if (rank) {
		const i = Number(rank[1]) || ["", "one", "two", "three"].indexOf(rank[1]!);
		return lessons[i - 1] ?? null;
	}
	if (resumeLast.test(words)) {
		// Older builds could save this command itself as the lesson title.
		// Keep that chat accessible by number without looping back into it.
		return lessons.find(lesson => !resumeLast.test(requestWords(lesson.title))) ?? lessons[0] ?? null;
	}
	const named = words.match(/^(?:resume|open lesson|continue with) (?:(?:my|our) )?(.{1,100}?)(?: lesson| session)?$/);
	if (!named) return;
	const terms = named[1]!.split(" ");
	return lessons.find(lesson => {
		const title = normalize(lesson.title).split(" ");
		return terms.every(term => title.includes(term));
	}) ?? null;
}
