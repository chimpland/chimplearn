import { parseSpokenNumber, parseWordInteger, type LabId } from "./lab-engine";

export function markerTime(text:string) {
	if (/^(?:go to|at) (?:time )?(?:one )?half (?:a |of a )?second$/.test(text)) return 0.5;
	const match = /^(?:go to|at) (?:time )?(.{1,48}?) seconds?$/.exec(text) ?? /^(?:go to|at) (?:time )?(\d+(?:\.\d+)?)$/.exec(text);
	if (!match) return null;
	const seconds = parseSpokenNumber(match[1]!);
	return seconds !== null && seconds >= 0 ? seconds : null;
}

export type StudyView = "home" | "review" | "map" | "lab" | "quest" | "teach" | "desk" | "motion";
export type StudyCommand = {id:number; text:string};
type Destination = {view: StudyView | null; topic?: string; challenge?:number; local?:boolean; section?:string; lab?:LabId} | "relay" | null;

// Keep a fixed order even when there are no lessons or no speech bridge.
// An activity number only opens a screen. It cannot grant permission.
export const activities = [
	{view:"map", label:"Learning map"},
	{view:"review", label:"Start review"},
	{view:"teach", label:"Teach the chimp"},
	{view:"motion", label:"Graph my motion"},
	{view:"lab", label:"Physics lab"},
	{view:"quest", label:"Offline quest", local:true},
	{view:"desk", label:"Desk Coach"},
	{view:"quest", label:"New quest"},
] as const;

export function activityDestination(item:typeof activities[number]) {
	return "local" in item ? {view:item.view, local:item.local} : {view:item.view};
}

// Numbers are positions in the displayed map. A topic title is never
// interpreted as a command or attached to a model request.
export function mapChallenge(words: string) {
	if (/^(?:challenge|review|practice) (?:my |the )?weakest (?:topic|skill)$/.test(words)) return 1;
	const target = /^(?:challenge|review|practice) topic (?:number )?([\da-z -]{1,36})$/.exec(words)?.[1];
	if (!target) return;
	if (/^\d{1,3}$/.test(target)) return Number(target);
	const match = /^(?:(one|two) hundred(?: (?:and )?(?=[a-z])|$))?([a-z]+(?:[ -][a-z]+)?)?$/.exec(target);
	if (!match) return;
	const hundreds = match[1] === "two" ? 200 : match[1] ? 100 : 0;
	const rest = match[2] ? parseWordInteger(match[2].split(/[ -]/)) : 0;
	if (rest !== null) return hundreds + rest;
}

export function labSection(words:string) {
	if (!/^(?:show|go to) (?:the )?(?:parameters|controls|predictions?|challenge|simulation|experiment)$/.test(words)) return;
	return /parameters|controls/.test(words) ? ".plab-params" : /challenge|prediction/.test(words) ? ".plab-challenge" : ".plab";
}

export function scrollLabSection(viewport: HTMLElement | null, selector: string) {
	const section = viewport?.querySelector(selector);
	// End at the last slider, leaving the force arrows visible above it.
	// The model notes below the sliders can still be read by scrolling.
	const sliders = selector === ".plab-params" && section?.closest('[data-lab="forces"]')
		? section.querySelector(".plab-param-grid") : null;
	(sliders ?? section)?.scrollIntoView?.({ block: sliders ? "end" : "start" });
}

export function studyDestination(text:string, view: StudyView | null): Destination {
	const phrase = text.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
	const words = phrase.toLowerCase();
	// Apple can coalesce these short, consecutive navigation phrases.
	// Only recognize a known location. Never execute an arbitrary suffix.
	const lab = words.match(/^(?:(?:open|start|show) (?:the )?)?physics lab[.!?,]? (.+)$/);
	const section = lab && labSection(lab[1]!);
	if (section) return {view:"lab",section};
	if (lab && /^(?:forces?|friction|free[- ]body diagram)$/.test(lab[1]!)) return {view:"lab",lab:"forces"};
	// A lesson can contain the word "forces". Only a named lab or an
	// explicit navigation request should take over the notebook.
	const forces = words.match(/^(?:(?:open|start|show) (?:the )?)?(?:forces? lab|friction lab|free[- ]body lab)(?:[.!?,]? (.+))?$/);
	const forceSection = forces?.[1] && labSection(forces[1]);
	if (forceSection) return {view:"lab",lab:"forces",section:forceSection};
	if (view !== "lab" && ((forces && !forces[1]) || /^(?:open|start|show) (?:the )?free[- ]body diagram$/.test(words))) {
		return {view:"lab",lab:"forces"};
	}
	if (view && /^(?:back to (?:my |the )?(?:lesson|notebook|tutor)|(?:close|exit|leave) (?:the )?(?:study room|study|lab|(?:physics|forces?|friction|free[- ]body) lab|review|quiz|quest|teach[- ]?back|coach|desk coach|panel|graph|motion graph|(?:learning |study )?map))$/.test(words)) return {view:null};
	if (/^(?:(?:open|go to|show|enter|back to|return to) (?:my |the )?)?(?:study room|study hub)$/.test(words)) return {view:"home"};
	if (view === "home") {
		const number = /^(?:(?:open|start|play|choose) )?activity (?:number )?([a-z]+|\d{1,2})$/.exec(words)?.[1];
		const item = number ? activities[(parseWordInteger([number]) ?? 0)-1] :
			activities.find(activity => activity.label.toLowerCase() === words);
		if (item) return activityDestination(item);
	}
	if (/^(?:(?:open|show|go to|back to) (?:my |the )?)?(?:learning|study) map$/.test(words)) return {view:"map"};
	if (view === "map" && /^(?:refresh|retry) (?:the )?map$/.test(words)) return {view:"map"};
	if ((view === "review" || view === "home") && words === "retry lessons") return {view};
	if (view !== "map" && view !== "teach") {
		const challenge = mapChallenge(words);
		if (challenge !== undefined) return {view:"map", challenge};
	}
	const teach = phrase.match(/^(?:teach (?:the chimp|pip)|(?:(?:start|open|play) (?:a |the )?)?teach[- ]?back)(?: (?:about|on) (.+))?$/i);
	if (teach) return teach[1] ? {view:"teach", topic:teach[1]} : {view:"teach"};
	if (view === "teach" && words === "new topic") return {view:"teach"};
	if (/^(?:graph (?:my |this |the )?motion|plot (?:my |the )?motion|(?:show |open )?(?:the )?motion graph|plot my work)$/.test(words)) return {view:"motion"};
	if (view === "motion" && markerTime(words) !== null) return "relay";
	if (view === "motion" && /^(?:(?:what if )?(?:the )?(?:acceleration|initial velocity|time) (?:doubles?|doubled|halves|halved)|(?:double|halve) (?:the )?(?:acceleration|time|initial velocity)|(?:clear|reset) comparison|(?:insert|copy|add) (?:the )?(?:graph|prediction|comparison) result|(?:show|plot) (?:velocity|displacement|position)(?: graph)?)$/.test(words)) return "relay";
	if ((view === "home" && words === "review") || /^(?:review (?:my )?(?:mistakes|misses|answers)|(?:open|start|begin) (?:my |the )?(?:daily |spaced )?review|quiz me again)$/.test(words)) return {view:"review"};
	if (/^(?:(?:open|start|enter|launch|show) (?:the )?)?(?:physics lab|science lab)$/.test(words) || /^(?:open|start) (?:the )?lab$/.test(words)) return {view:"lab"};
	if (/^(?:watch my work|watch me work|(?:open |show |start )?(?:the )?(?:desk coach|camera coach))$/.test(words)) return {view:"desk"};
	if (/^(?:start|play|open) (?:the )?(?:offline|starter|physics|sky) (?:quest|mission)$/.test(words)) return {view:"quest", local:true};
	const build = phrase.match(/^gamify (?:the topic of )?(.+)$/i) ?? phrase.match(/^(?:make|build|create|generate|start)(?: me)? (?:a |an |my )?(?:new )?(?:quest|mission) (?:about|on|for) (.+)$/i);
	// A dictated explanation must never double as a paid quest request.
	if (build && (!view || view === "home")) return {view:"quest", topic:build[1]};
	if (/^(?:new quest|(?:make|build|open|create|start) (?:a |the )?(?:new )?quest|quest builder)$/.test(words)) return {view:"quest"};
	// Desk Coach owns the entire final, including corrections and answers.
	// Its parser ignores unrecognized commands instead of editing the lesson.
	if (view === "desk") return "relay";
	// Keep game finals isolated even while a round is loading or finished.
	if (view === "lab" || view === "review" || view === "map" || view === "quest" || view === "teach") return "relay";
	return null;
}
