"use client";

import { createContext, useState } from "react";

// A lesson map, a source image and a learner's work are never tutor illustrations.
// Scope these contexts to the session so other panes and sessions stay independent.
export const TutorVisualsHidden = createContext(false);
export const InTeachingPassage = createContext(false);

type Attempt = {
	questionId: string | null;
	tool?: string;
	pluginQuestion?: boolean;
	requiresReveal: boolean;
	practicing: boolean;
};

export function hideTutorVisuals({ questionId, tool, pluginQuestion, requiresReveal, practicing }: Attempt, opened: string | null) {
	if (practicing) return true;
	if (!pluginQuestion && (!tool || tool === "ask_user_question")) return false;
	// A teach check can be waiting while the learner is still reading. Once
	// opened, folding its dock to scroll back must not reveal the example.
	return !requiresReveal || (questionId !== null && opened === questionId);
}

export function useTeachingVisuals(attempt: Attempt) {
	const [opened, reportOpened] = useState<string | null>(null);
	return { hidden: hideTutorVisuals(attempt, opened), reportOpened };
}
