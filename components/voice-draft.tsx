"use client";

import { createContext, createRef, useCallback, useContext, useState, type ReactNode, type RefObject } from "react";
import type { Sheet } from "./voice-field";
import type { LessonMode } from "./voice-landing";
import { SessionStarter } from "./start-session";

export type DraftPick = { id: string; name: string; statement: string };

// Home and /chat/new edit one unsent opening in this window. A visit to the
// sample, a session or a provider dialog must not discard the text or picks.
// Nothing here goes to browser storage, chat history or lesson progress.
export const OpeningSheet = createContext<RefObject<Sheet | null> | null>(null);

function emptyDraft() {
	return {
		text: "", mode: "teach" as LessonMode, picks: [] as DraftPick[],
		starter: new SessionStarter(), source: createRef<Sheet>(),
	};
}

function useDraftState() {
	return useState(emptyDraft);
}
const Opening = createContext<ReturnType<typeof useDraftState> | null>(null);

export function OpeningDraftProvider({ children }: { children: ReactNode }) {
	const value = useDraftState();
	return <Opening.Provider value={value}>
		<OpeningSheet.Provider value={value[0].source}>{children}</OpeningSheet.Provider>
	</Opening.Provider>;
}

export function useOpeningDraft() {
	const local = useDraftState();
	const [draft, update] = useContext(Opening) ?? local;
	const setText = useCallback((text: string) => update(d => ({ ...d, text })), [update]);
	const setMode = useCallback((mode: LessonMode) => update(d => d.mode === mode ? d : { ...d, mode }), [update]);
	const setPicks = useCallback((picks: DraftPick[]) => update(d => ({ ...d, picks })), [update]);
	// A late successful send can only retire the draft it started with.
	const sent = useCallback((text: string) => update(d => {
		if (d.starter !== draft.starter) return d;
		if (d.text.trim() !== text || d.picks !== draft.picks) return { ...d, starter: new SessionStarter() };
		return emptyDraft();
	}), [draft.starter, draft.picks, update]);
	return { ...draft, setText, setMode, setPicks, sent };
}
