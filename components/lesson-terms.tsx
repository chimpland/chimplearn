import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { MarkdownStrong, mdComponents } from "./md-blocks";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";

// Restrict glosses to unambiguous, explicitly emphasized terms in tutor prose.
// A question, code block, or learner draft never receives a hint.
const glossary = new Map(Object.entries({
	"rhetorical situation": "The writer, audience, purpose, context and occasion that shape a text.",
	"exigence": "The problem or event that prompts someone to write or speak.",
	"rhetorical choice": "A decision about language or structure that serves a purpose for a particular audience.",
	"line of reasoning": "How the claims and evidence build toward a conclusion.",
	"qualified thesis": "A defensible claim that states when or how far it holds.",
	"counterargument": "A reasoned challenge to a claim or its supporting evidence.",
	"null space": "All inputs that a linear transformation maps to zero.",
	"rank": "The dimension of a matrix’s column space. Count the pivots.",
	"pivot column": "A column containing a leading entry in echelon form.",
	"directional derivative": "The rate of change of a function along a chosen unit direction.",
	"laplace transform": "An integral transform that can turn a differential equation into an algebraic one.",
	"opportunity cost": "The value of the best alternative forgone.",
	"marginal cost": "The change in total cost per additional unit of output.",
	"marginal revenue": "The change in total revenue per additional unit sold.",
	"price elasticity of demand": "The percentage change in quantity demanded divided by the percentage change in price.",
	"momentum": "Mass times velocity. Its direction is the direction of motion.",
	"electric field": "Force per unit positive test charge, including direction.",
	"electric potential": "Electric potential energy per unit charge relative to a reference.",
	"capacitance": "Charge stored on one plate per volt across a capacitor.",
	"limiting reactant": "The reactant that runs out first and sets the maximum product yield.",
	"formal charge": "The charge assigned to an atom when bonding electrons are shared equally.",
	"molecular geometry": "The arrangement of atoms in space. Lone pairs influence the shape.",
	"electronegativity": "How strongly an atom attracts shared electrons in a bond.",
}));

// Track rendered tutor prose in document order. Streaming, history loads
// and unmounts can change which occurrence introduces a term.
const lessons = new WeakMap<Element, Map<string, Map<HTMLElement, (first: boolean) => void>>>();

function Introduction({ term, definition }: { term: string; definition: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [first, setFirst] = useState(false);
	const [open, setOpen] = useState(false);
	useLayoutEffect(() => {
		const node = ref.current;
		const scope = node?.closest("[data-session-surface]") ?? node?.closest(".lh-source-passage");
		if (!node || !scope) return;
		const terms = lessons.get(scope) ?? new Map<string, Map<HTMLElement, (first: boolean) => void>>();
		lessons.set(scope, terms);
		const key = term.trim().toLowerCase();
		const mentions = terms.get(key) ?? new Map<HTMLElement, (first: boolean) => void>();
		terms.set(key, mentions);
		const update = () => {
			let earliest: HTMLElement | undefined;
			for (const item of mentions.keys()) {
				if (!earliest || item.compareDocumentPosition(earliest) & Node.DOCUMENT_POSITION_FOLLOWING) earliest = item;
			}
			mentions.forEach((set, item) => set(item === earliest));
		};
		mentions.set(node, setFirst);
		update();
		return () => {
			mentions.delete(node);
			if (!mentions.size) terms.delete(key);
			else update();
		};
	}, [term]);
	return <span ref={ref}>{first ? <TooltipProvider delayDuration={250}><Tooltip open={first && open} onOpenChange={setOpen}>
		<TooltipTrigger asChild>
			<strong data-streamdown="strong" className="cl-term" role="button" tabIndex={0}
				onClick={event => { event.preventDefault(); setOpen(true); }}
				onKeyDown={event => {
					if (event.key === "Escape") setOpen(false);
					else if (event.key === "Enter" || event.key === " ") setOpen(!open);
					else return;
					event.stopPropagation();
					event.preventDefault();
				}}>{term}</strong>
		</TooltipTrigger>
		<TooltipContent className="max-w-64 text-sm leading-snug">{definition}</TooltipContent>
	</Tooltip></TooltipProvider> : <MarkdownStrong>{term}</MarkdownStrong>}</span>;
}

function LessonTerm(props: ComponentProps<typeof MarkdownStrong>) {
	const term = props.children;
	const definition = typeof term === "string" && glossary.get(term.trim().toLowerCase());
	if (!definition || typeof term !== "string") return <MarkdownStrong {...props}/>;
	return <Introduction term={term} definition={definition}/>;
}

// The Markdown renderer also imports plugin surfaces that can reach chat.
let components: typeof mdComponents;
export function lessonComponents() {
	return components ??= { ...mdComponents, strong: LessonTerm };
}
