"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUpRight, List, LocateFixed } from "lucide-react";
import type { PlanNodeStatus, PlanTree } from "@/src/core";
import { Lake } from "./study-art";

const labels = { visited:"Visited", current:"Current", upcoming:"Upcoming" };

// The host reserves Tab. This page owns both the index and the SVG links,
// including the close button supplied by the page frame.
export function walkPlan(event: KeyboardEvent<HTMLDivElement>) {
	if (event.key !== "Tab" || event.metaKey || event.altKey || event.ctrlKey) return;
	const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button, a[href], [tabindex='0']")]
		.filter(el=>!el.matches(":disabled") && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
	if (!all.length) return;
	event.preventDefault();
	event.stopPropagation();
	if (event.shiftKey) all.reverse();
	const index = all.indexOf(document.activeElement as HTMLElement);
	all[(index + 1) % all.length]?.focus({preventScroll:true});
	const item = document.activeElement;
	if (item?.closest(".plan-index")) item.scrollIntoView?.({block:"nearest"});
}

export function PlanIndex({ tree, selected, statusOf, locate, nodeLink, follow, children }: {
	tree: PlanTree | null;
	selected: string | null;
	statusOf: (id:string)=>PlanNodeStatus;
	locate: (id:string)=>void;
	nodeLink?: (id:string)=>{href:string; label:string} | undefined;
	follow?: (href:string)=>void;
	children: ReactNode;
}) {
	const [expanded,setExpanded] = useState(false);
	const toggle = useRef<HTMLButtonElement>(null);
	const id = useId();
	const nodes = tree?.nodes ?? [];
	const active = nodes.find(node=>node.id===selected);
	const link = active && nodeLink?.(active.id);
	const incoming = new Set(tree?.edges.filter(edge=>edge.to===active?.id).map(edge=>edge.from));
	function diagram() {
		setExpanded(false);
		toggle.current?.focus({preventScroll:true});
	}
	return <div className="plan-spread" data-expanded={expanded || undefined} data-empty={!nodes.length || undefined}>
		{!!nodes.length && <>
			<button type="button" ref={toggle} className="plan-toggle" aria-expanded={expanded} aria-controls={id}
				onClick={()=>setExpanded(!expanded)}><List size={17}/>{expanded ? "Diagram" : "Topic index"}</button>
			<nav className="plan-index" id={id} aria-label="Lesson topics">
				<div className="plan-ridge"><Lake/><h2>Lesson plan</h2></div>
				<p>Choose a topic to find it on the diagram.</p>
				<ol>{nodes.map((node,i)=>{
					const status = statusOf(node.id);
					return <li key={node.id} data-chosen={node===active || undefined}>
						<button type="button" className="plan-topic" aria-current={status==="current" ? "step" : undefined}
							aria-expanded={node===active} onClick={()=>locate(node.id)}>
							<span aria-hidden="true">{i+1}</span>
							<span>{node.title}<small>{labels[status]}</small></span>
						</button>
						{node===active && <div className="plan-detail">
							{node.summary && <p>{node.summary}</p>}
							{incoming.size>0 && <p>Builds on {nodes.filter(n=>incoming.has(n.id)).map(n=>n.title).join(", ")}</p>}
							<button className="plan-locate" type="button" onClick={()=>{locate(node.id);diagram();}}>
								<LocateFixed size={15}/>Show on diagram
							</button>
							{link && follow && <button type="button" onClick={()=>follow(link.href)}>{link.label}<ArrowUpRight size={15}/></button>}
						</div>}
					</li>;
				})}</ol>
			</nav>
		</>}
		<div className="plan-canvas">{children}</div>
	</div>;
}
