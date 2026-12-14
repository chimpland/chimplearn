"use strict";

// Pure rules shared with the browser fallback. No transcript, topic, image,
// answer strings or file paths are part of the ledger.
const validId = key => typeof key === "string" &&
	/^(?:(?:review|quest)-[0-9a-f]{32}|(?:physics-lab|local):[a-z0-9:-]{1,100})$/.test(key);
const integer = n => Number.isSafeInteger(n) && n >= 0;
const validRecord = data => data && typeof data === "object" &&
	Object.keys(data).length === 5 && ["due", "interval", "attempts", "streak", "last"].every(k => integer(data[k])) &&
	data.streak <= data.attempts && data.due >= data.last;

function initialProgress() {
	return {xp:0, badges:[], days:{}, records:{}};
}

function validProgress(value) {
	if (!value || Object.keys(value).length !== 4 || !integer(value.xp) ||
		!Array.isArray(value.badges) || value.badges.length > 512 || !value.badges.every(validId) ||
		!value.days || !value.records || typeof value.days !== "object" || typeof value.records !== "object" ||
		Array.isArray(value.days) || Array.isArray(value.records)) return false;
	const days = Object.entries(value.days);
	const records = Object.entries(value.records);
	return days.length <= 400 && days.every(([id, xp]) => /^\d{4}-\d\d-\d\d$/.test(id) && integer(xp)) &&
		records.length <= 1200 && records.every(([id, rec]) => validId(id) && validRecord(rec));
}

function dayStamp(date) {
	return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}

function updateProgress(current, event, date = new Date()) {
	if (!event || !validId(event.id) || !integer(event.points) || event.points > 100) return null;
	const {id, record, points} = event;
	const next = {...current};
	if (record !== undefined) {
		if (!validRecord(record)) return null;
		const prior = current.records[id];
		if (prior && (prior.attempts >= record.attempts || prior.last > record.last)) return current;
		const map = {...current.records};
		delete map[id];
		map[id] = record;
		next.records = Object.fromEntries(Object.entries(map).slice(-1200));
	} else {
		if (current.badges.includes(id)) return current;
		// Only a handful of experiments can be earned, but a new batch of
		// daily teaching stamps arrives each day. Retire old stamps first.
		next.badges = [...current.badges, id];
		if (next.badges.length > 512) {
			const stamp = next.badges.findIndex(key => key.startsWith("local:teach:"));
			next.badges.splice(Math.max(0, stamp), 1);
		}
	}
	next.xp += points;
	const day = dayStamp(date);
	next.days = Object.fromEntries(Object.entries({...current.days, [day]:(current.days[day] || 0) + points}).slice(-400));
	return next;
}

module.exports = {initialProgress, validProgress, updateProgress, dayStamp};
