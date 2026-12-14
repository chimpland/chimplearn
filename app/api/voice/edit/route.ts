/**
 * POST /api/voice/edit — one-shot Strong-model editing of a learner's spoken draft.
 * Thin wrapper over the server barrel (the import law).
 */

import { handleVoiceEditRequest } from "@/src/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
	return handleVoiceEditRequest(request);
}
