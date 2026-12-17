import { useState } from "react";
import { PlanBlock, PlanPopup } from "../components/plan-block";
import { PlanMarginalia } from "../components/plan-window";
import { PlanButton } from "../components/study/plan-button";
import { TopBar } from "../components/top-bar";
import { ReadingSwitch } from "../components/lesson-reader";
import { PhaseChip } from "../components/phase-divider";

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
	const [reading,setReading] = useState(false);
	return <div data-session-surface="" className="relative h-dvh min-w-0 flex flex-col">
		<TopBar companionReveal={<span hidden data-right-panel-reveal=""/>}>
			<button data-plugin-chrome-title="" className="min-w-4 shrink truncate font-title" type="button">How position and velocity change when a cart turns around</button>
			<div className="min-w-4 flex-1"/>
			<PlanButton open={open} onToggle={()=>setOpen(!open)}/>
			<ReadingSwitch reading={reading} toggle={()=>setReading(!reading)}/>
			<PhaseChip phase="teach"/>
		</TopBar>
		<div className="relative min-h-0 flex-1 overflow-hidden">
		<output>{followed}</output>
		<div className="h-full overflow-y-auto">
			<div style={{maxWidth:460,margin:"auto"}}>
				<PlanBlock data={{...tree,nodes:tree.nodes.map(n=>({...n,status:"upcoming"}))}} onOpen={()=>setOpen(true)}/>
			</div>
			<button type="button" data-margin-plan="" style={{width:110,height:160}} onClick={()=>setOpen(true)}>
				<PlanMarginalia messages={messages}/>
			</button>
		</div>
		{open && <PlanPopup messages={window.emptyPlan?[]:messages} onClose={()=>setOpen(false)}
			nodeLink={id=>id==="start" ? {href:"#first-passage",label:"Go to teaching step"} : undefined}
			onFollowNode={href=>{setFollowed(href);setOpen(false);}}/>}
		</div>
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
