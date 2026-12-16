import type { dockHeightBudget } from "./dock-height";

export function fitAnswerPanes(spread: HTMLElement, budget: ReturnType<typeof dockHeightBudget>, readingHeight: number) {
	// A split quiz needs room for the heading, some prompt text, a choice
	// and its confidence control at once. On very short windows allow the
	// outer dock to scroll, but keep a finite cap on both inner pages.
	if (budget.questionMaxHeight !== null) {
		const rem = Number.parseFloat(getComputedStyle(spread.ownerDocument.documentElement).fontSize) || 0;
		const floor = spread.querySelector("[data-question-options]")
			? Math.max(18 * rem, readingHeight + 13 * rem)
			: Math.max(14 * rem, readingHeight + 5 * rem);
		if (budget.questionMaxHeight < floor) {
			budget.questionMaxHeight = Math.ceil(floor);
			budget.scrollWholeContent = true;
		}
	}
}
