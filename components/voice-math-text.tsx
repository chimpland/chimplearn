import katex from "katex";
import { readContentSpans } from "@/src/core";

/** Parse math alone. Prose, URLs and HTML remain literal learner text. */
export function LearnerMath({ text }: { text: string }) {
	if (!text.includes("$") && !text.includes("\\(") && !text.includes("\\[")) return text;
	return <>{readContentSpans(text).map((span, index) => {
		if (span.kind !== "math" || !span.body.trim() || span.body.length > 4000) return span.raw;
		try {
			const formula = span.body.includes("\\frac") ? "\\displaystyle " + span.body : span.body;
			const html = katex.renderToString(formula, {
				displayMode: span.display, trust: false, throwOnError: true,
				maxExpand: 250, maxSize: 12, strict: "ignore",
			});
			return <span key={index} className="voice-equation" data-tex={span.body}
				dangerouslySetInnerHTML={{ __html: html }} />;
		} catch { return span.raw; }
	})}</>;
}
