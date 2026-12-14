import type { AppearanceSettings } from "./settings.ts";

/** Local faces in app/chimpland.css and the two Next font variables. */
export const BUNDLED_READING_FONTS: Readonly<Record<string, string>> = {
	"Lexend Deca": "var(--cl-sans)",
	"Reenie Beanie": "var(--cl-hand)",
	"CMU Serif": "var(--cl-serif)",
	"Source Sans 3": "var(--font-sans3)",
	"JetBrains Mono": "var(--font-jetbrains)",
};

export function themeReadingFont(theme: string) {
	return theme === "chimpland" || theme === "chimpland-paper" ? "Lexend Deca" : null;
}

/** One family per user choice. Escape it as a CSS string on both sides of
 * hydration, including when React serializes the initial inline style. */
export function readingFontStack(family: string): string {
	const bundled = Object.hasOwn(BUNDLED_READING_FONTS, family) ? BUNDLED_READING_FONTS[family] : null;
	const escaped = family.replace(/["\\;\n\r\f]/g, c => "\\" + c.charCodeAt(0).toString(16) + " ");
	return '"' + escaped + '", ' + (bundled ? bundled + ", " : "") + "var(--font-sans3), ui-sans-serif, system-ui, sans-serif";
}

type Typography = Pick<AppearanceSettings, "fontFamily" | "proseFontSize" | "sessionNameSerif" | "codeLigatures" | "mdRendering">;

/** Omit unset variables so theme defaults in CSS remain live. */
export function typographyVars(a?: Typography): Record<string, string> {
	const vars: Record<string, string> = {};
	if (a?.fontFamily) vars["--font-prose"] = readingFontStack(a.fontFamily);
	if (a?.proseFontSize !== undefined) vars["--lh-prose-size"] = String(a.proseFontSize) + "px";
	if (a?.codeLigatures !== undefined) vars["--lh-code-ligatures"] = a.codeLigatures ? "normal" : "none";
	if (a?.sessionNameSerif === false) vars["--font-title"] = "var(--font-prose)";
	if (a?.mdRendering?.headingWeight !== undefined) vars["--lh-heading-weight"] = String(a.mdRendering.headingWeight);
	return vars;
}
