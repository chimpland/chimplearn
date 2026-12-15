import { useState } from "react";
import { PlanPopup } from "../components/plan-block";

// A fork and a join make the difference between dependencies, lesson
// history and plan order observable without a tutor or a saved record.
const tree = {
	version:1,
	nodes:[
		{id:"start",title:"Choose a direction",summary:"Use the same positive direction throughout the experiment."},
		{id:"position",title:"Position and displacement"},
		{id:"time",title:"Elapsed time"},
		{id:"velocity",title:"Average velocity"},
		{id:"change",title:"How does a change of direction affect the velocity of a cart as it rolls back down the same ramp?"},
		{id:"slope",title:"Read the slope"},
		{id:"turn",title:"Find the turning point"},
	],
	edges:[["start","position"],["start","time"],["position","velocity"],["time","velocity"],
		["velocity","change"],["change","slope"],["slope","turn"]].map(([from,to])=>({from,to})),
};
const messages = [
	{parts:[{type:"tool-plan_init",state:"output-available",output:{tree}}]},
	{parts:[{type:"tool-quiz",state:"output-available",input:{nodeId:"start"},output:{correct:true}}]},
	{parts:[{type:"tool-quiz",state:"input-available",input:{nodeId:"velocity"}}]},
];

export function DiagramFixture() {
	const [open,setOpen] = useState(false);
	const [followed,setFollowed] = useState("");
	return <div className="relative h-dvh">
		<button type="button" data-open-plan="" onClick={()=>setOpen(true)}>Lesson plan</button>
		<output>{followed}</output>
		{open && <PlanPopup messages={window.emptyPlan?[]:messages} onClose={()=>setOpen(false)}
			nodeLink={id=>id==="start" ? {href:"#first-passage",label:"Go to teaching step"} : undefined}
			onFollowNode={href=>{setFollowed(href);setOpen(false);}}/>}
	</div>;
}

export function graphFixture(kind) {
	const points = [
		["position","Position","Position is measured from an origin.",-190,-97],
		["displacement","Displacement","Subtract the initial position from the final position.",-52,-34],
		["time","Elapsed time","The duration of an interval.",-219,75],
		["velocity","Average velocity","Displacement divided by elapsed time.",108,40],
		["speed","Average speed","Distance travelled divided by elapsed time.",-40,132],
		["slope","Slope of a position graph","The slope gives velocity.",218,-86],
	];
	const nodes = kind==="empty"?[]:points.map(([id,name,statement])=>({id,name,statement,aliases:[],
		createdAt:"2026-01-05T00:00:00.000Z",provenance:[{chatId:"demo-0",messageId:"first"}]}));
	const edges = !nodes.length ? [] : [["position","displacement"],["displacement","velocity"],
		["time","velocity"],["time","speed"],["velocity","slope"]].map(([from,to])=>({from,to}));
	return {nodes,propositions:nodes,edges,logicalEdges:edges,clusters:[],impLinks:[],chains:[],
		positions:Object.fromEntries(points.map(([id,,,x,y])=>[id,{x:x/4,y:y/4}])),
		nodeSessions:Object.fromEntries(nodes.map(n=>[n.id,["demo-0"]])),
		sessions:{"demo-0":"Kinematics of a cart"},fileSources:{}};
}
