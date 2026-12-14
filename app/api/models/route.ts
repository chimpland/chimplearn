import { modelCatalog, refreshConnectionCatalog, refreshModelCatalog } from "@/src/server";
import type { ModelCatalogRefreshResponse } from "@/src/core";

const headers = { "Cache-Control": "no-store" };

/**
 * The model picker's data (model-control wave): pi-ai's configured-provider
 * catalog as client-safe DTOs — id/name/cost/context/modality plus each
 * model's supported thinking levels. Reads bundled and locally saved
 * metadata; the existing connection catalogs still refresh independently.
 */
export async function GET(request?: Request) {
	const idle = process.env.LH_CHIMPLEARN === "1" && request?.headers.get("x-learnharness-discover-models") !== "1";
	await refreshConnectionCatalog(undefined, idle ? "local" : "discover");
	const catalog = modelCatalog();
	if (idle && catalog.providers.some(p=>p.id === "chatgpt" && p.keyPresent) && !catalog.models.some(m=>m.provider === "chatgpt")) {
		return Response.json({ ...catalog, chatGPTDiscoveryDeferred: true }, { headers });
	}
	return Response.json(catalog, { headers });
}

/** Only this explicit action may contact pi.dev. The API Proxy guards it. */
export async function POST() {
	let outcome;
	try { outcome = await refreshModelCatalog(); }
	catch { return Response.json({ error: "Model catalog refresh failed" }, { status: 502, headers }); }
	return Response.json({ outcome, catalog: modelCatalog() } satisfies ModelCatalogRefreshResponse, { headers });
}
