import {useState} from "react";
import {AbortTurnDialog} from "../components/abort-turn-dialog";
import {DeleteSessionDialog,DeleteFolderDialog,folderDeleteCopy} from "../components/delete-session-dialog";
import {DeleteNodeDialog} from "../components/delete-node-dialog";
import {DeleteSourceDialog} from "../components/delete-source-dialog";
import {PromptSegmentDialog} from "../components/settings/prompt-segment-dialog";

export function Confirmations(){
	const [active,show] = useState("");
	const long = "SyntheticLabel".repeat(8);
	const close = () => show("");
	const reject = () => { window.checks.writes.push("confirmation");throw Error("Unexpected confirmation"); };
	return <main>
		{["abort","session","folder","node","source","preview"].map(name=>
			<button key={name} data-testid={"open-"+name} onClick={()=>show(name)}>{name}</button>)}
		{active==="abort" && <AbortTurnDialog mode="turn" onClose={close} onConfirm={reject}/>}
		{active==="session" && <DeleteSessionDialog chat={{id:"fixture",title:long}} onClose={close} onDeleted={reject}/>}
		{active==="folder" && <DeleteFolderDialog folder={{id:"fixture",name:long,copy:folderDeleteCopy({sessions:2,notes:1,subfolders:0,parentName:null}),scope:{}}} onClose={close} onDeleted={reject}/>}
		{active==="node" && <DeleteNodeDialog nodes={[{id:"fixture",name:long}]} onClose={close} onDeleted={reject}/>}
		{active==="source" && <DeleteSourceDialog open sources={[{id:"fixture",kind:"chat",label:long}]} folders={[]} onClose={close} onDelete={reject}/>}
		{active==="preview" && <PromptSegmentDialog name={long} source="Offline fixture." override={null} mode="edit"
			returnFocusFallback={document.querySelector('[data-testid="open-preview"]')} onClose={close} onSave={reject} onDelete={reject}/>}
	</main>;
}
