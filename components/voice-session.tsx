"use client";

import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from "react";
import { StudyContext } from "./study/context";
import type { Dictation } from "./dictation";
import { isDictationActive } from "./dictation-state";

type VoiceSessionState = {
	recorder: Dictation;
	continued: boolean;
	setContinued: (enabled: boolean) => void;
	afterAnswer: () => void;
	navigateLesson?: (text: string) => string | undefined;
	resuming: boolean;
	page: string;
};
export const VoiceContext = createContext<VoiceSessionState | null>(null);

// Intent is scoped to this window and this one navigation.
let handoff: { path: string; until: number } | null = null;
export function continueVoiceInto(path: string) {
	handoff = { path, until: Date.now() + 30_000 };
}

export function VoiceSession({ recorder, chatId, targetKey, waiting, navigateLesson, children }: {
	recorder: Dictation;
	navigateLesson?: VoiceSessionState["navigateLesson"];
	chatId?: string;
	targetKey?: string;
	waiting?: boolean;
	children: ReactNode;
}) {
	const room = useContext(StudyContext);
	const inStudy = !!room?.view;
	const [continued, setContinued] = useState(true);
	const [pending, setPending] = useState(false);
	const afterAnswer = useCallback(() => {
		if (continued && chatId) setPending(true);
	}, [chatId, continued]);

	useEffect(() => {
		if (chatId && handoff?.path === "/chat/" + chatId && Date.now() <= handoff.until) {
			handoff = null;
			setPending(true);
		}
	}, [chatId]);

	useEffect(() => {
		const leave = () => {
			if (document.hidden && recorder.active) recorder.cancel();
		};
		document.addEventListener("visibilitychange", leave);
		return () => document.removeEventListener("visibilitychange", leave);
	}, [recorder.active, recorder.cancel]);

	useEffect(() => {
		if (!pending) return;
		// Only an existing spoken lesson can resume. Home and the new-session
		// picker always wait for an explicit microphone action.
		if (inStudy || !chatId || !continued || recorder.error || (recorder.active && recorder.phase !== "stopping")) {
			setPending(false);
			return;
		}
		if (waiting || recorder.blocked || recorder.active) return;
		// Start only after the visible editor owns the new question. Keep
		// waiting if the tutor finishes while the learner is in another app.
		let timer: ReturnType<typeof setTimeout>;
		const ready = () => {
			clearTimeout(timer);
			if (document.hidden || !document.hasFocus()) return;
			timer = setTimeout(() => {
				if (document.hidden || !document.hasFocus()) return;
				setPending(false);
				if (!isDictationActive()) recorder.toggle();
			}, 350);
		};
		ready();
		window.addEventListener("focus", ready);
		document.addEventListener("visibilitychange", ready);
		return () => {
			clearTimeout(timer);
			window.removeEventListener("focus", ready);
			document.removeEventListener("visibilitychange", ready);
		};
	}, [inStudy, chatId, pending, waiting, continued, recorder.toggle, recorder.active, recorder.phase, recorder.error, recorder.blocked]);

	const page = chatId ? JSON.stringify([chatId, targetKey ?? "notes"]) : "home";
	return <VoiceContext.Provider value={{ recorder, continued, setContinued, afterAnswer, navigateLesson, resuming: pending, page }}>
		{children}
		{pending && <button type="button" className="voice-waiting lh-no-drag" onClick={() => setPending(false)}>
			Mic will resume when ready · Cancel
		</button>}
	</VoiceContext.Provider>;
}
