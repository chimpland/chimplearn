import { BookOpen } from "lucide-react";
import { fuzzyScore } from "@/src/core";
import { cn } from "@/lib/utils";
import { BananaCart } from "./sample-art";

// Only the session picker knows about this entry. It has no activity date,
// folder, chat file or progress, and never displaces a learner's latest chat.
export const sampleSession = { id: "sample/banana", title: "The runaway banana" };

export function matchesSample(query: string, filter: string) {
	return filter !== "practice" && fuzzyScore(query, sampleSession.title, "Sample lesson") !== null;
}

export function SampleBookmark() {
	return <svg aria-hidden="true" className="sample-bookmark" viewBox="0 0 248 152" fill="none" strokeLinecap="round" strokeLinejoin="round">
		<path d="M6 140Q49 22 120 89Q175 13 245 140" fill="currentColor" opacity=".18"/>
		<path d="M4 140H244" stroke="currentColor" strokeWidth="4"/>
		<g transform="translate(-44 -2)"><BananaCart/></g>
	</svg>;
}

export function SampleSessionRow({ compact, active, selected, onOpen }: {
	compact: boolean; active: boolean; selected: boolean; onOpen: () => void;
}) {
	return <button type="button" data-testid="sample-session" data-session-id={sampleSession.id}
		title={sampleSession.title} aria-current={active ? "page" : undefined} onClick={onOpen}
		className={cn("flex w-full items-center gap-2 px-3 text-left hover:bg-accent",
			compact ? "h-8 text-sm" : "py-2", active && "bg-accent",
			selected && !active && "bg-accent/60 ring-1 ring-inset ring-border")}>
		<span className="min-w-0 flex-1">
			<span className={cn("cl-session-title block truncate", compact ? "font-ui" : "font-prose text-(length:--lh-prose-size)")}>{sampleSession.title}</span>
			<span className={compact ? "sr-only" : "block text-xs text-muted-foreground"}>Sample lesson</span>
		</span>
		{compact ? <BookOpen size={16} className="shrink-0 text-[var(--lh-accent)]" aria-hidden/> :
			<SampleBookmark/>}
	</button>;
}
