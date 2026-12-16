import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MathfieldElement } from "mathlive";
import { X } from "lucide-react";
import { PathText } from "./file-path-chip";
import type { formatVoiceWork } from "@/src/core";
type VoiceWorkResult = ReturnType<typeof formatVoiceWork>;
import { downloadFile } from "./artifacts/download";
import { typstHandout } from "./typst-handout";
import { FunctionPlot } from "./voice-plot";

type MathLive = typeof import("mathlive");
type Row = { text: string; note: boolean };
type Props = {
	question?: string;
	calculator: boolean;
	lines: string[];
	notes?: ReadonlySet<number>;
	work?: VoiceWorkResult;
	modelLines?: ReadonlySet<number>;
	change: (lines: string[], notes: Set<number>, history: boolean) => void;
};

function Equation({ api, text, index, edit }: {
	api: MathLive; text: string; index: number; edit: (text: string) => void;
}) {
	const host = useRef<HTMLDivElement>(null);
	const element = useRef<MathfieldElement | null>(null);
	const last = useRef<string | null>(null);
	const update = useRef(edit);
	useLayoutEffect(() => { update.current = edit; });
	useLayoutEffect(() => {
		const field = new api.MathfieldElement();
		field.mathVirtualKeyboardPolicy = "manual";
		field.setAttribute("aria-label", "Equation " + (index + 1));
		field.addEventListener("input", () => {
			const ascii = field.getValue("ascii-math").trim();
			// Retain typesetting for notation outside the scalar parser.
			const next = /\\(?:begin|int|sum|prod|lim|partial|infty|vec|overrightarrow|matrix|mathbb|text)\b/.test(field.value)
				? "$" + field.value + "$" : ascii;
			last.current = next;
			update.current(next);
		});
		host.current!.append(field);
		element.current = field;
		last.current = null;
		return () => { field.remove(); element.current = null; };
	}, [api, index]);
	useLayoutEffect(() => {
		if (last.current === text) return;
		last.current = text;
		element.current!.setValue(/^\$.*\$$/.test(text) ? text.slice(1,-1) : api.convertAsciiMathToLatex(text),
			{ silenceNotifications: true });
	}, [api, text, index]);
	return <div ref={host} className="cl-equation"/>;
}

export function givenValue(text: string) {
	const match = /^(\s*[a-zA-Z]\w*\s*=\s*)([+-]?(?:\d+\.?\d*|\.\d+))(\s+[a-zA-Z°Ω]+(?:\/[a-zA-Z]+(?:\^?2|²)?)?)?\s*$/.exec(text);
	if (!match || !Number.isFinite(+match[2]!)) return;
	return { prefix: match[1]!, value: +match[2]!, suffix: match[3] ?? "" };
}

function Given({ text, change }: { text: string; change: (value: string, history: boolean) => void }) {
	const given = givenValue(text)!;
	const [radius] = useState(() => Math.abs(given.value) * 2 || 10);
	const dragging = useRef(false);
	const bound = Math.max(radius, Math.abs(given.value));
	return <input type="range" min={-bound} max={bound} step={bound / 100} value={given.value}
		aria-label={"Vary " + given.prefix.split("=")[0]!.trim()}
		onKeyUp={() => dragging.current = false} onPointerUp={() => dragging.current = false} onPointerCancel={() => dragging.current = false}
		onBlur={() => dragging.current = false}
		onChange={e => {
			const n = Number((+e.target.value).toPrecision(4));
			change(given.prefix + n + given.suffix, !dragging.current);
			dragging.current = true;
		}}/>;
}

export function WorkRows({ question, calculator, lines, notes, work, modelLines, change }: Props) {
	const [api, setApi] = useState<MathLive>();
	const [failed, setFailed] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const focus = useRef<number | null>(0);
	useEffect(() => {
		let active = true;
		void import("mathlive").then(module => {
			if (!active) return;
			// KaTeX fonts already ship locally with the lesson renderer.
			module.MathfieldElement.fontsDirectory = null;
			module.MathfieldElement.soundsDirectory = null;
			setApi(module);
		}).catch(() => setFailed(true));
		return () => { active = false; };
	}, []);
	useLayoutEffect(() => {
		if (focus.current == null || (!api && !failed)) return;
		const target = root.current?.querySelector<HTMLElement>(`[data-step="${focus.current}"] :is(math-field,input[type=text])`);
		if (target) { target.focus(); focus.current = null; }
	});
	const rows = (lines.length ? lines : [""]).map((text, i) => ({
		text, note: notes ? notes.has(i) : !!text && !work?.steps.some(s => s.line === i && s.kind !== "text"),
	}));
	function save(next: Row[], history = true) {
		change(next.map(row => row.text), new Set(next.flatMap((row,i) => row.note ? [i] : [])), history);
	}
	function insert(index: number, note: boolean) {
		focus.current = index;
		save(rows.toSpliced(index, 0, { text: "", note }));
	}
	return <div className="voice-paper cl-rows" ref={root} onKeyDown={e => e.stopPropagation()}>
		<div className="voice-work">
			{failed && <small>Math keyboard unavailable. Plain input still works.</small>}
			{rows.map(({ text, note }, i) => {
				const edit = (value: string, history = true) => save(rows.with(i, { text: value, note }), history);
				const steps = work?.steps.filter(s => s.line === i && !s.inferred);
				const result = steps?.find(s => s.kind === "calculation");
				const given = !note && givenValue(text) && work?.variables.some(v => v.line === i);
				const warning = steps?.find(s => s.warning)?.warning;
				return <div key={i} data-step={i} onKeyDown={e => {
					if (e.key === "Enter" && !e.nativeEvent.isComposing && !(e.target as HTMLElement).closest("button")) {
						e.preventDefault(); insert(i+1, e.shiftKey);
					}
				}}>
					<span>{i+1}</span>
					{note || !api ? <input type="text" value={text} placeholder={note ? "Why does this step follow?" : "Equation"}
						aria-label={(note ? "Reason " : "Equation ") + (i+1)} onChange={e => edit(e.target.value)}/>
						: <Equation api={api} index={i} text={text} edit={edit}/>}
					<button type="button" aria-label={"Remove line " + (i+1)} onClick={() => save(rows.toSpliced(i,1))}><X size={14}/></button>
					{calculator && given && <Given text={text} change={edit}/>}
					{result && <div className="cl-chain">{result.markdown.replace(/^\$|\$$/g,"").split(/\s+=\s+/).slice(1).map((part,j) =>
						<div key={j}><PathText text={"$= " + part + "$"}/></div>)}</div>}
					{modelLines?.has(i) && <small>Model edit</small>}
					{calculator && !note && text && (!given || warning) && <small>{warning || (result ? "Calculated locally" : work?.curves?.some(c => text.startsWith(c.name + "(")) ? "Function" : "Not checked")}</small>}
				</div>;
			})}
			<div className="cl-insert">
				<button type="button" onClick={() => insert(rows.length, false)}>+ Equation</button>
				<button type="button" onClick={() => insert(rows.length, true)}>+ Reason</button>
				{lines.some(line => line.trim()) && <button type="button" title="Download practice sheet and your work as a separate key (.typ)"
					onClick={() => downloadFile("practice.typ", typstHandout(question, lines), "text/plain;charset=utf-8")}>Typst handout</button>}
			</div>
			{work?.curves?.length ? <FunctionPlot curves={work.curves}/> : null}
		</div>
	</div>;
}
