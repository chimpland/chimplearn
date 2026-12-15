"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpLeft, List, Maximize, Minus, Plus, X } from "lucide-react";
import type { GraphNode, GraphSnapshot } from "@/src/core";
import { Illustration } from "./study-art";

// The shell claims Tab. Keep key events for sliders and nested menus
// local, and let Escape go through the registered popup layer.
export function walkGraphMenu(event:KeyboardEvent<HTMLDivElement>) {
	if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
	const key = event.key;
	const section = event.currentTarget.querySelector<HTMLElement>("[data-graph-settings], [role=menu]");
	if (!section || !section.parentElement?.contains(event.target as Node)) return;
	const menu = section.matches("[role=menu]");
	if (key!=="Tab" && !(menu && ["ArrowDown","ArrowUp","Home","End"].includes(key))) return;
	const controls = [...section.querySelectorAll<HTMLElement>("button, input, select, [tabindex='0']")]
		.filter(el=>el.tabIndex>=0 && !el.matches(":disabled") && el.getClientRects().length);
	if (!controls.length) return;
	event.stopPropagation();
	event.preventDefault();
	if (event.shiftKey || key==="ArrowUp" || key==="End") controls.reverse();
	const current = controls.indexOf(event.target as HTMLElement);
	controls[key==="Home" || key==="End" ? 0 : (current+1)%controls.length]?.focus();
}

// Use the same edges and filter as the canvas. In particular, a chain with
// multiple premises has a junction, not independent single-premise proofs.
export function Connections({snapshot, visible, id, pick}: {
	snapshot:GraphSnapshot; visible:ReadonlySet<string>; id:string; pick:(id:string)=>void;
}) {
	const before = new Set<string>(), after = new Set<string>();
	for (const edge of snapshot.edges) {
		if (edge.from===id && visible.has(edge.to)) after.add(edge.to);
		if (edge.to===id && visible.has(edge.from)) before.add(edge.from);
	}
	return <>
		{[before,after].map((ids,i)=>ids.size>0 && <div key={i} className="knowledge-links">
			<h4>{i ? "Leads to" : "Builds on"}</h4>
			{snapshot.nodes.filter(node=>ids.has(node.id)).map(node=>
				<button type="button" key={node.id} onClick={()=>pick(node.id)}>
					{i ? <ArrowDownRight size={16}/> : <ArrowUpLeft size={16}/>}{node.name}
				</button>)}
		</div>)}
	</>;
}

export function KnowledgeIndex({nodes, visible, selected, pick, browse, toggle, query, clear, zoom, fit, children}: {
	nodes:readonly GraphNode[]; visible:ReadonlySet<string>; selected?:string;
	pick:(id:string)=>void; browse:boolean; toggle:(open:boolean)=>void;
	query:string; clear:()=>void; zoom:(factor:number)=>void; fit:()=>void; children:ReactNode;
}) {
	const id = useId();
	const list = useRef<HTMLElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const rows = useMemo(()=>nodes.filter(n=>visible.has(n.id)),[nodes,visible]);
	// Treat the topics as one Tab stop even for very long graphs.
	const [cursor,setCursor] = useState<string>();
	const current = rows.find(node=>node.id===cursor)?.id ?? rows[0]?.id;
	function adjust(factor?:number) {
		toggle(false);
		if (factor) zoom(factor);
		else fit();
	}
	function openIndex(open:boolean) {
		toggle(open);
		if (open) requestAnimationFrame(()=>{
			const root = list.current;
			(root?.querySelector<HTMLButtonElement>('.knowledge-topic[tabindex="0"]') ??
				root?.querySelector<HTMLButtonElement>(".knowledge-clear"))?.focus();
		});
		else button.current?.focus();
	}
	return <div className="knowledge-book" data-browsing={browse || undefined}>
		<div className="knowledge-pages">
			<nav ref={list} className="knowledge-index lh-no-drag" aria-label="Knowledge graph index" aria-description="Use the up and down arrows to move between topics." id={id}
				onKeyDown={e=>{
					if (!e.metaKey && !e.altKey && !e.ctrlKey && ["ArrowDown","ArrowUp","Home","End"].includes(e.key)) {
						const topics = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".knowledge-topic")];
						if (!topics.length) return;
						e.preventDefault(); e.stopPropagation();
						if (e.key==="ArrowUp" || e.key==="End") topics.reverse();
						const index = topics.indexOf(e.target as HTMLButtonElement);
						topics[e.key==="Home" || e.key==="End" ? 0 : (index+1)%topics.length]?.focus();
					}
					if (e.key==="Escape" && button.current?.offsetWidth) {
						e.preventDefault(); e.stopPropagation(); openIndex(false);
					}
				}}>
				<h2><Illustration kind="map"/>{query.trim() ? "Search results" : "Knowledge graph"}</h2>
				{query.trim() && <button type="button" className="knowledge-clear" onClick={clear}><X size={14}/>Clear search</button>}
				{!rows.length && <p role="status">{query.trim() ? "No matching nodes." : "No topics in these folders. Adjust the folder filter."}</p>}
				{rows.length>0 && <ul>
					{rows.map(node=><li key={node.id}>
						<button type="button" className="knowledge-topic" aria-current={selected===node.id || undefined}
							tabIndex={node.id===current ? 0 : -1} onFocus={()=>setCursor(node.id)}
							onClick={()=>pick(node.id)}>{node.name}</button>
					</li>)}
				</ul>}
			</nav>
			<div className="knowledge-sheet">{children}</div>
		</div>
		<div className="knowledge-tools lh-no-drag">
			<button ref={button} type="button" className="knowledge-toggle" aria-expanded={browse}
				aria-controls={id} onClick={()=>openIndex(!browse)}><List size={16}/>{browse ? "Graph" : "Index"}</button>
			<span>Choose a topic to see its connections and sources.</span>
			<div role="group" aria-label="Graph view">
				<button type="button" aria-label="Zoom out" title="Zoom out" disabled={!rows.length} onClick={()=>adjust(.8)}><Minus size={16}/></button>
				<button type="button" aria-label="Fit visible nodes" title="Fit visible nodes" disabled={!rows.length} onClick={()=>adjust()}><Maximize size={16}/></button>
				<button type="button" aria-label="Zoom in" title="Zoom in" disabled={!rows.length} onClick={()=>adjust(1.25)}><Plus size={16}/></button>
			</div>
		</div>
	</div>;
}
