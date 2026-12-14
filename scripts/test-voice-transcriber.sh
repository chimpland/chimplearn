#!/usr/bin/env bash
#
# Compile and smoke-test native/VoiceTranscriber.swift on Apple Silicon macOS 26+.
#
# - Uses the exact swiftc build contract (`-parse-as-library -O -target arm64-apple-macosx26.0`).
# - Runs strictly with `--no-download` / `VOICE_TRANSCRIBER_NO_DOWNLOAD=1` so tests never
#   trigger Apple Speech asset downloads, access the microphone, or read user data.
# - Synthesizes test speech locally with `say` + `afconvert` when `en-US` assets are already
#   installed on the machine; skips live transcription cleanly otherwise.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/native/VoiceTranscriber.swift"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/lh-voice-transcriber.XXXXXX")"
BIN="$TMP_DIR/VoiceTranscriber"

cleanup() {
	rm -rf "$TMP_DIR"
}
trap cleanup EXIT

export VOICE_TRANSCRIBER_NO_DOWNLOAD=1

echo "==> Compiling $SRC"
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx26.0 "$SRC" -o "$BIN"
echo "    OK: compiled $BIN"

echo "==> Checking unsupported locale error contract"
set +e
UNSUP_OUT="$("$BIN" xx-YY --no-download </dev/null)"
UNSUP_RC=$?
set -e
if [ "$UNSUP_RC" -eq 0 ]; then
	echo "FAIL: expected non-zero exit for unsupported locale, got 0" >&2
	exit 1
fi
python3 - "$UNSUP_OUT" <<'PY'
import json, sys
lines = [l for l in sys.argv[1].splitlines() if l.strip()]
assert len(lines) == 1, f"expected 1 JSON line, got {lines!r}"
obj = json.loads(lines[0])
assert obj.get("type") == "error" and isinstance(obj.get("message"), str) and obj["message"], obj
print(f"    OK: {obj['message']}")
PY

echo "==> Checking empty stdin EOF (en-US, no download)"
set +e
EMPTY_OUT="$("$BIN" en-US --no-download </dev/null)"
EMPTY_RC=$?
set -e
if [ "$EMPTY_RC" -ne 0 ]; then
	python3 - "$EMPTY_OUT" <<'PY'
import json, sys
lines = [l for l in sys.argv[1].splitlines() if l.strip()]
if len(lines) == 1:
    obj = json.loads(lines[0])
    if obj.get("type") == "error" and "not installed" in obj.get("message", "").lower():
        print(f"    SKIP live speech tests: {obj['message']}")
        sys.exit(0)
print(f"FAIL: unexpected error on empty stdin: {lines!r}", file=sys.stderr)
sys.exit(1)
PY
	exit 0
fi
python3 - "$EMPTY_OUT" <<'PY'
import json, sys
lines = [l for l in sys.argv[1].splitlines() if l.strip()]
assert lines == ['{"type":"ready"}'], f"expected only ready event, got {lines!r}"
print("    OK: ready + clean exit 0 on empty stdin")
PY

echo "==> Checking odd 1-byte stdin EOF"
ODD_OUT="$(printf '\x00' | "$BIN" en --no-download)"
python3 - "$ODD_OUT" <<'PY'
import json, sys
lines = [l for l in sys.argv[1].splitlines() if l.strip()]
assert lines == ['{"type":"ready"}'], f"expected only ready event, got {lines!r}"
print("    OK: ready + clean exit 0 on trailing odd byte")
PY

echo "==> Synthesizing local test speech with say + afconvert"
say -v Samantha -o "$TMP_DIR/eof.aiff" "Testing immediate end of file."
say -v Samantha -o "$TMP_DIR/cmd1.aiff" "Next question."
say -v Samantha -o "$TMP_DIR/cmd2.aiff" "Explain the chain rule with an example."
for name in eof cmd1 cmd2; do
	afconvert -f WAVE -d LEI16@16000 -c 1 "$TMP_DIR/$name.aiff" "$TMP_DIR/$name.wav"
done

echo "==> Running synthetic streaming tests (immediate EOF + multi-command with silence)"
python3 - "$BIN" "$TMP_DIR" <<'PY'
import json
import os
import struct
import subprocess
import sys
import threading
import time
import wave

bin_path, tmp_dir = sys.argv[1], sys.argv[2]

def load_pcm(name):
    with wave.open(os.path.join(tmp_dir, f"{name}.wav"), "rb") as w:
        assert w.getnchannels() == 1 and w.getsampwidth() == 2 and w.getframerate() == 16000
        return w.readframes(w.getnframes())

def trim_trailing_silence(pcm, threshold=200):
    samples = struct.unpack("<" + "h" * (len(pcm) // 2), pcm)
    end = len(samples)
    while end > 0 and abs(samples[end - 1]) < threshold:
        end -= 1
    return struct.pack("<" + "h" * end, *samples[:end])

def validate_event(obj):
    etype = obj.get("type")
    if etype == "ready":
        assert set(obj.keys()) == {"type"}, obj
    elif etype in ("partial", "final"):
        assert set(obj.keys()) == {"type", "text"}, obj
        assert isinstance(obj["text"], str) and obj["text"].strip() == obj["text"] and obj["text"], obj
    elif etype == "error":
        assert set(obj.keys()) == {"type", "message"}, obj
        assert isinstance(obj["message"], str) and obj["message"], obj
    else:
        raise AssertionError(f"Unknown event type: {obj!r}")

def run_stream_test(locale, pcm_bytes, chunk_size, realtime):
    proc = subprocess.Popen(
        [bin_path, locale, "--no-download"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    )
    ready_raw = proc.stdout.readline().decode("utf-8").strip()
    ready_obj = json.loads(ready_raw)
    validate_event(ready_obj)
    assert ready_obj["type"] == "ready", f"Expected ready first, got {ready_obj!r}"

    events = []
    t0 = time.monotonic()

    def read_stdout():
        for raw in proc.stdout:
            line = raw.decode("utf-8").strip()
            if not line:
                continue
            obj = json.loads(line)
            validate_event(obj)
            events.append((time.monotonic() - t0, obj))

    reader = threading.Thread(target=read_stdout)
    reader.start()

    for i in range(0, len(pcm_bytes), chunk_size):
        proc.stdin.write(pcm_bytes[i : i + chunk_size])
        proc.stdin.flush()
        if realtime:
            time.sleep(chunk_size / 32000.0)

    t_eof = time.monotonic()
    proc.stdin.close()
    reader.join()
    rc = proc.wait()
    eof_latency = time.monotonic() - t_eof
    return rc, eof_latency, events

# Test A: Immediate EOF with no trailing silence, short 'en' tag, odd 777-byte chunks
eof_pcm = trim_trailing_silence(load_pcm("eof"))
rc, eof_lat, events = run_stream_test("en", eof_pcm, chunk_size=777, realtime=True)
assert rc == 0, f"Test A failed rc={rc}, events={events}"
assert not any(e["type"] == "error" for _, e in events), events
partials = [e["text"] for _, e in events if e["type"] == "partial"]
finals = [e["text"] for _, e in events if e["type"] == "final"]
assert partials, "Test A expected at least one partial event"
assert finals, "Test A expected finalized transcript on immediate EOF"
joined_a = " ".join(finals).lower()
assert "end of file" in joined_a, f"Test A unexpected final transcript: {finals!r}"
assert eof_lat < 3.0, f"Test A EOF exit too slow: {eof_lat:.3f}s"
print(f"    OK (immediate EOF, locale=en, odd chunks): finals={finals!r}, partials={len(partials)}, eof_exit={eof_lat:.3f}s")

# Test B: Two utterances separated by 2.5s silence, streamed in real-time 32ms chunks
lead = b"\x00" * int(16000 * 2 * 0.25)
sil = b"\x00" * int(16000 * 2 * 2.5)
cmd1 = load_pcm("cmd1")
cmd2 = load_pcm("cmd2")
multi_pcm = lead + cmd1 + sil + cmd2
rc, eof_lat, events = run_stream_test("en-US", multi_pcm, chunk_size=1024, realtime=True)
assert rc == 0, f"Test B failed rc={rc}, events={events}"
assert not any(e["type"] == "error" for _, e in events), events
finals = [e["text"] for _, e in events if e["type"] == "final"]
partials = [e["text"] for _, e in events if e["type"] == "partial"]
assert len(finals) >= 2, f"Test B expected >=2 separate final segments, got {finals!r}"
assert len(finals) == len(set(finals)), f"Test B found duplicate final segments: {finals!r}"
joined_b = " ".join(finals).lower()
assert "next question" in joined_b, f"Test B missing first command: {finals!r}"
assert "chain rule" in joined_b, f"Test B missing second command: {finals!r}"
# Verify first command finalized BEFORE EOF (i.e. during the silence gap)
cmd1_final_times = [t for t, e in events if e["type"] == "final" and "next question" in e["text"].lower()]
total_stream_dur = len(multi_pcm) / 32000.0
assert cmd1_final_times and cmd1_final_times[0] < total_stream_dur, (
    f"Test B expected first command to finalize during silence before EOF ({total_stream_dur:.2f}s), got {cmd1_final_times}"
)
assert eof_lat < 3.0, f"Test B EOF exit too slow: {eof_lat:.3f}s"
print(f"    OK (multi-command + silence): finals={finals!r}, cmd1_final_at={cmd1_final_times[0]:.2f}s/{total_stream_dur:.2f}s, partials={len(partials)}, eof_exit={eof_lat:.3f}s")
PY

echo "ALL CHECKS PASSED"
