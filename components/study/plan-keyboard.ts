"use client";

import { useLayoutEffect, type Dispatch, type KeyboardEvent, type RefObject, type SetStateAction } from "react";
import type { Viewport } from "../pan-zoom";

type Surface = RefObject<HTMLDivElement | null>;

// The shell normally reserves Tab. Keep it inside the open graph, including
// its SVG links and corner controls, then return to the original opener.
export function usePlanKeyboard(root: Surface, viewport: Surface, atFit: boolean, setView: Dispatch<SetStateAction<Viewport>>, fit: () => void) {
	useLayoutEffect(() => {
		const frame = root.current;
		const previous = document.activeElement;
		if (!frame || !previous || previous === document.body) return;
		const entry = frame.querySelector<HTMLButtonElement>(".plan-blank button") ?? viewport.current;
		entry?.focus?.({ preventScroll: true });
		return () => {
			if (frame.contains(document.activeElement) && previous instanceof HTMLElement && previous.isConnected)
				previous.focus({ preventScroll: true });
		};
	}, [root, viewport]);

	function walk(event: KeyboardEvent<HTMLDivElement>) {
		if (event.key !== "Tab" || event.metaKey || event.altKey || event.ctrlKey) return;
		const all = [...event.currentTarget.querySelectorAll<HTMLElement | SVGElement>("button:enabled, a[href], [tabindex='0']")]
			.filter(el => el.getClientRects().length && getComputedStyle(el).visibility === "visible");
		if (!all.length) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.shiftKey) all.reverse();
		const next = all[(all.findIndex(el => el === document.activeElement) + 1) % all.length];
		next?.focus({ preventScroll: true });
		// A previous pan can put a newly focused link offscreen.
		if (next instanceof SVGElement && !atFit) fit();
	}

	function pan(event: KeyboardEvent<HTMLDivElement>) {
		if (event.altKey || event.ctrlKey || event.metaKey || atFit || !event.key.startsWith("Arrow")) return;
		event.preventDefault();
		event.stopPropagation();
		const dx = event.key === "ArrowLeft" ? 48 : event.key === "ArrowRight" ? -48 : 0;
		const dy = event.key === "ArrowUp" ? 48 : event.key === "ArrowDown" ? -48 : 0;
		setView(v => ({ ...v, x: v.x + dx, y: v.y + dy }));
	}
	return { walk, pan };
}
