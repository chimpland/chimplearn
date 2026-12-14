import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the lesson and study lists distinguish an unreadable directory from an empty library", async t => {
	const dir = mkdtempSync(join(tmpdir(),"chimplearn-unavailable-"));
	t.after(()=>rmSync(dir,{force:true,recursive:true}));
	process.env.LH_DATA_DIR = dir;
	process.env.LH_AUTH_FILE = join(dir,"fake-auth");
	const { PATHS } = await import("../config.ts");
	assert.ok(PATHS.chats.startsWith(join(dir,"chats")));
	const chats = await import("../app/api/chats/route.ts");
	const study = await import("../app/api/study/route.ts");
	rmSync(PATHS.chats,{force:true,recursive:true});
	writeFileSync(PATHS.chats,"fixture");
	for (const read of [chats.GET,study.GET]) {
		const res = await read();
		assert.equal(res.status,503);
		assert.equal(res.headers.get("Cache-Control"),"no-store");
		assert.equal((await res.text()).includes(dir),false);
	}
	rmSync(PATHS.chats);
	assert.deepEqual(await (await chats.GET()).json(),{chats:[]});
	assert.deepEqual(await study.GET().json(),{cards:[]});
});
