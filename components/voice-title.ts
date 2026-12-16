/** The sidebar is plain text. Keep the full worked draft in the opening
 * prompt, while giving equation-first sessions a short, legible name. */
export function openingTitle(text: string): string {
	if (!/\$[^$\n]+\$/.test(text)) return text;
	const lines = text.split(/\n+/);
	const prose = lines.find(line => line && !line.includes("$"));
	if (prose) return prose;
	const final = lines.at(-1)!.replace(/^\$|\$$/g, "");
	const readable = (value: string) => value
		.replace(/\\text\{([^{}]+)\}/g, "$1").replace(/\\,/g, " ")
		.replace(/\\cdot/g, "×").replace(/\\div/g, "÷")
		.replace(/\^2\b/g, "²").replace(/\^3\b/g, "³").replace(/\s+/g, " ").trim();
	const first = lines[0]!;
	if (!first.startsWith("$")) {
		// A motion sentence can contain several assignments in the prose.
		// Keep its quantities, stripping only the display annotations.
		const plain = first.replace(/\$([^$\n]+)\$/g, (_, math: string) =>
			readable(math.replace(/^(?:v_[if]|t)\s*=\s*/, "")));
		if (!/[\\{}$]/.test(plain)) return plain;
	}
	const [variable, ...working] = final.split(/\s*=\s*/);
	const answer = readable(working.at(-1) ?? "");
	const labels: Record<string, string> = { a: "Acceleration", v: "Velocity", v_f: "Final velocity", v_i: "Initial velocity", F: "Force", K: "Kinetic energy", p: "Momentum", t: "Time", d: "Distance" };
	const label = final.includes("\\text{") && Object.hasOwn(labels, variable!) ? labels[variable!]! : readable(variable!);
	if (working.length && !/[\\{}$]/.test(label + answer)) return label + " = " + answer;
	return "Worked equations";
}
