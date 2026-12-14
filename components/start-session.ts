import { clearOpeningPrompt, OPENING_PROMPT_FAILURE, stashOpeningPrompt } from "./opening-prompt";

interface SessionCreation {
	title: string;
	kind?: "practice";
	graphContext?: { propositions: readonly { id: string; name: string; statement: string }[] };
}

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

/** Per source-composer instance. Retain a successful creation if storage
 * fails, so an unchanged retry does not create another empty session.
 * Changed text/context/settings is a different start, not a stale title.
 */
export class SessionStarter {
	private created?: { identity: string; id: string };

	async start(body: SessionCreation, fetchLike: typeof fetch, settingsIdentity?: string): Promise<string> {
		const identity = JSON.stringify([body, settingsIdentity]);
		if (this.created?.identity !== identity) {
			if (this.created) clearOpeningPrompt(this.created.id);
			this.created = undefined;
			const res = await fetchLike("/api/chats", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...body, title: openingTitle(body.title) }),
			});
			if (!res.ok) throw new Error(OPENING_PROMPT_FAILURE);
			const result = await res.json() as { id?: unknown };
			if (typeof result.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(result.id)) throw new Error(OPENING_PROMPT_FAILURE);
			this.created = { identity, id: result.id };
		}
		if (!stashOpeningPrompt(this.created.id, body.title)) throw new Error(OPENING_PROMPT_FAILURE);
		return `/chat/${this.created.id}`;
	}
}
