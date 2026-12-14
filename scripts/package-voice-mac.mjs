// The upstream signed release path is deliberately independent of this
// side-by-side, locally signed application and its bundled Swift helper.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { build, Platform, Arch } = require("electron-builder");
const config = require("js-yaml").load(readFileSync("electron-builder.yml", "utf8"));

config.appId = "local.learnharness.voice";
config.productName = "Chimplearn";
// The upstream hook replaces the icon with the LearnHarness fallback.
delete config.afterPack;
config.mac.icon = "dist/Chimplearn.icns";
config.mac.extendInfo.NSMicrophoneUsageDescription = "Chimplearn uses your microphone to transcribe lessons, calculations and voice commands.";
config.mac.extendInfo.NSCameraUsageDescription = "When you start Desk Coach, Chimplearn reads your paper locally on this Mac. It never sends camera images to a tutor.";
config.mac.extraResources.push({ from: "dist/StudyPage", to: "StudyPage" });
const entitlements = readFileSync(config.mac.entitlements, "utf8").replace("</dict>", "<key>com.apple.security.device.camera</key><true/></dict>");
config.mac.entitlements = "dist/chimplearn.plist";
writeFileSync(config.mac.entitlements, entitlements);
config.extraMetadata = { lhVoice: true };
config.directories.output = "dist/voice";
config.publish = null;
config.mac.extraResources.push({ from: "dist/VoiceTranscriber", to: "VoiceTranscriber" });
config.mac.extendInfo.NSSpeechRecognitionUsageDescription = "Turn your spoken work into editable text and math on this Mac.";
Object.assign(config.mac, { identity: "-", hardenedRuntime: false, notarize: false, minimumSystemVersion: "26.0" });
// Passing the complete object would merge it with electron-builder.yml again,
// attempting to copy standalone's symlinks twice.
const path = "dist/voice-builder.json";
writeFileSync(path, JSON.stringify(config));
await build({ config: path, targets: Platform.MAC.createTarget(["dir"], Arch.arm64), publish: "never" });
