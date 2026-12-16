import { questionCardGeometry, type QuestionLayout } from "./question-layout";

/** Add a little writing room after measuring the question, without changing
 * its column breakpoints. A null override leaves the responsive dock alone. */
export function answerDockWidth(rem: number, containerMax: number, layout: QuestionLayout | null): number | null {
	const { container, chrome } = questionCardGeometry(rem);
	const width = layout ? Math.max(container, layout.width + chrome) : container;
	const target = Math.min(containerMax, width + 4 * rem);
	return target > container ? target : null;
}

/** Fit two legible panes in the actual lesson column. The transcript's
 * reading width should not cap a working area containing two documents. */
export function answerWorkspaceWidth(rem: number, blockWidth: number): number | null {
	const available = blockWidth - rem;
	return available >= 50 * rem ? Math.min(available, 92 * rem) : null;
}

/** Use a single margin for the plan. On smaller windows the full plan
 * remains available from the header and the notebook keeps both panes. */
export function answerSpace(rem: number, block: number, planMargin: number) {
	const beside = planMargin > 0 ? answerWorkspaceWidth(rem, block - planMargin) : null;
	const width = beside ?? answerWorkspaceWidth(rem, block);
	const offset = beside ? Math.max(0, planMargin - (block - beside) / 2) : 0;
	return { width, offset };
}
