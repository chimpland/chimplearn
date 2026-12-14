import { getChat, handleStudyGuide, listChats, recentCards } from "@/src/server";

export const dynamic = "force-dynamic";

export function GET() {
	const headers = {"Cache-Control":"no-store"};
	try {
		return Response.json({cards: recentCards(listChats({strict:true}), getChat)}, {headers});
	} catch {
		return Response.json({error:"Couldn’t load your lessons."}, {status:503,headers});
	}
}

export const POST = handleStudyGuide;
