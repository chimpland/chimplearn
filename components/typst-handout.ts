// Learner and tutor text are data. Never evaluate them as Typst markup.
function literal(value: string) {
	return '"' + value.replace(/[\u0000-\u001f\u007f]/g, c => c === "\n" ? "\n" : " ")
		.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n") + '"';
}

export function typstHandout(question: string | undefined, lines: readonly string[]) {
	const steps = lines.map(line => line.trim()).filter(Boolean);
	const prompt = question?.trim() || "Reconstruct the solution and explain each decision.";
	const grid = (key: boolean) => steps.map((line, i) =>
		`#grid(columns: (2em, 1fr), [${i + 1}.], ${key ? "text(" + literal(line) + ")" : "line(length: 100%, stroke: 0.5pt + luma(175))"})`
	).join(key ? "\n#v(0.6em)\n" : "\n#v(1.75em)\n");
	return `#set page(paper: "us-letter", margin: 0.8in, numbering: "1")
#set text(size: 11pt)
= Try it from memory
#text(${literal(prompt)})

#v(1em)
*Show your work.* Explain why each step follows.
#v(1.5em)
${grid(false)}

#v(1em)
*Transfer.* What could change about the problem while the same method still works?
#pagebreak()
= Answer key
#text(fill: luma(90), size: 9pt)[Your notebook at export time. Check the reasoning before sharing.]
#v(1em)
${grid(true)}
`;
}
