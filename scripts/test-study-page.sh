#!/usr/bin/env bash
#
# Compile and smoke-test native/StudyPage.swift on Apple Silicon macOS 26+.
#
# - Uses the exact swiftc build contract (`-parse-as-library -O -target arm64-apple-macosx26.0`).
# - Generates synthetic JPEG/PNG/blank/GIF fixtures locally via Swift CoreGraphics + CoreText
#   (no camera access, no downloads, no live user data).
# - Verifies top-down English OCR ordering, JSON contract, bounded stdin (max 3 MiB),
#   malformed input handling, and zero stray stderr/file output.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/native/StudyPage.swift"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/lh-study-page.XXXXXX")"
BIN="$TMP_DIR/StudyPage"
SANDBOX_TMP="$TMP_DIR/run-tmp"

cleanup() {
	rm -rf "$TMP_DIR"
}
trap cleanup EXIT

mkdir -p "$SANDBOX_TMP"

echo "==> Compiling $SRC"
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx26.0 "$SRC" -o "$BIN"
echo "    OK: compiled $BIN"

echo "==> Generating synthetic image fixtures via Swift"
xcrun swift - "$TMP_DIR" <<'SWIFT'
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

let outDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)

func renderPage(width: Int, height: Int, lines: [(text: String, y: CGFloat)]) -> CGImage {
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue
    guard let ctx = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: colorSpace,
        bitmapInfo: bitmapInfo
    ) else {
        fatalError("Failed to create CGContext")
    }

    ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

    let font = CTFontCreateWithName("Helvetica-Bold" as CFString, 44, nil)
    let black = CGColor(colorSpace: colorSpace, components: [0.05, 0.05, 0.05, 1.0])!

    for entry in lines {
        let attrs: [CFString: Any] = [
            kCTFontAttributeName: font,
            kCTForegroundColorAttributeName: black,
        ]
        let attrString = CFAttributedStringCreate(nil, entry.text as CFString, attrs as CFDictionary)!
        let ctLine = CTLineCreateWithAttributedString(attrString)
        ctx.textPosition = CGPoint(x: 80, y: entry.y)
        CTLineDraw(ctLine, ctx)
    }

    guard let image = ctx.makeImage() else {
        fatalError("Failed to create CGImage")
    }
    return image
}

func saveImage(_ image: CGImage, to url: URL, type: UTType, quality: Double? = nil) {
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil) else {
        fatalError("Failed to create image destination for \(url.lastPathComponent)")
    }
    var props: [CFString: Any] = [:]
    if let quality {
        props[kCGImageDestinationLossyCompressionQuality] = quality
    }
    CGImageDestinationAddImage(dest, image, props.isEmpty ? nil : props as CFDictionary)
    guard CGImageDestinationFinalize(dest) else {
        fatalError("Failed to write \(url.lastPathComponent)")
    }
}

let pageImage = renderPage(
    width: 1200,
    height: 800,
    lines: [
        ("Physics Homework Problem 4", 620),
        ("Velocity equals distance over time", 400),
        ("Final answer is 42 meters", 180),
    ]
)
saveImage(pageImage, to: outDir.appendingPathComponent("page.png"), type: .png)
saveImage(pageImage, to: outDir.appendingPathComponent("page.jpg"), type: .jpeg, quality: 0.92)

let blankImage = renderPage(width: 800, height: 400, lines: [])
saveImage(blankImage, to: outDir.appendingPathComponent("blank.png"), type: .png)
saveImage(blankImage, to: outDir.appendingPathComponent("sample.gif"), type: .gif)
SWIFT
echo "    OK: generated page.png, page.jpg, blank.png, sample.gif"

echo "==> Running OCR and contract checks"
python3 - "$BIN" "$TMP_DIR" "$SANDBOX_TMP" <<'PY'
import json
import os
import subprocess
import sys

bin_path, tmp_dir, sandbox_tmp = sys.argv[1], sys.argv[2], sys.argv[3]
MAX_BYTES = 3 * 1024 * 1024

def run_cli(payload: bytes, args=None):
    cmd = [bin_path] + (args or [])
    env = {
        "HOME": os.environ.get("HOME", ""),
        "TMPDIR": sandbox_tmp,
        "LANG": "en_US.UTF-8",
    }
    proc = subprocess.run(
        cmd,
        input=payload,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        timeout=90,
    )
    return proc.returncode, proc.stdout.decode("utf-8", errors="replace"), proc.stderr.decode("utf-8", errors="replace")

def parse_single_json(stdout_text: str):
    lines = [line for line in stdout_text.splitlines() if line.strip()]
    assert len(lines) == 1, f"expected single JSON line on stdout, got: {stdout_text!r}"
    obj = json.loads(lines[0])
    assert isinstance(obj, dict), f"expected JSON object, got: {obj!r}"
    return obj

def assert_success_page(filename: str):
    with open(os.path.join(tmp_dir, filename), "rb") as f:
        data = f.read()
    rc, out, err = run_cli(data)
    assert rc == 0, f"{filename}: expected exit 0, got rc={rc}, out={out!r}, err={err!r}"
    assert err == "", f"{filename}: expected empty stderr, got {err!r}"
    obj = parse_single_json(out)
    assert set(obj.keys()) == {"lines", "confidence", "lineConfidence"}, f"{filename}: unexpected keys {obj!r}"
    lines = obj["lines"]
    conf = obj["confidence"]
    assert isinstance(lines, list) and all(isinstance(x, str) and x for x in lines), obj
    assert isinstance(conf, (int, float)) and 0.5 <= conf <= 1.0, obj
    scores = obj["lineConfidence"]
    assert isinstance(scores, list) and len(scores) == len(lines) > 0, obj
    assert all(isinstance(s, (int, float)) and 0 <= s <= 1 for s in scores), obj
    assert abs(sum(scores) / len(scores) - conf) < 1e-6, obj

    lowered = [line.lower() for line in lines]
    idx_top = next((i for i, s in enumerate(lowered) if "physics" in s and "problem" in s), None)
    idx_mid = next((i for i, s in enumerate(lowered) if "velocity" in s and "distance" in s), None)
    idx_bot = next((i for i, s in enumerate(lowered) if "final answer" in s and "42" in s), None)
    assert idx_top is not None, f"{filename}: missing top line in {lines!r}"
    assert idx_mid is not None, f"{filename}: missing middle line in {lines!r}"
    assert idx_bot is not None, f"{filename}: missing bottom line in {lines!r}"
    assert idx_top < idx_mid < idx_bot, f"{filename}: lines not ordered top-down: {lines!r}"
    print(f"    OK ({filename}): lines={lines!r}, confidence={conf:.3f}")

def assert_error_case(label: str, payload: bytes, args=None):
    rc, out, err = run_cli(payload, args=args)
    assert rc != 0, f"{label}: expected non-zero exit, got 0 (out={out!r})"
    assert err == "", f"{label}: expected empty stderr, got {err!r}"
    obj = parse_single_json(out)
    assert set(obj.keys()) == {"error"}, f"{label}: unexpected keys {obj!r}"
    assert isinstance(obj["error"], str) and obj["error"].strip(), obj
    print(f"    OK ({label}): error={obj['error']!r}")

# 1. Synthetic PNG and JPEG OCR (top-down ordering + high confidence)
assert_success_page("page.png")
assert_success_page("page.jpg")

# 2. Blank valid PNG -> empty lines, zero confidence
with open(os.path.join(tmp_dir, "blank.png"), "rb") as f:
    blank_bytes = f.read()
rc, out, err = run_cli(blank_bytes)
assert rc == 0 and err == "", f"blank.png failed: rc={rc}, out={out!r}, err={err!r}"
blank_obj = parse_single_json(out)
assert blank_obj == {"lines": [], "lineConfidence": [], "confidence": 0}, blank_obj
print(f"    OK (blank.png): {blank_obj}")

# 3. Malformed, unsupported, empty, oversized, and unexpected-arg inputs
assert_error_case("empty stdin", b"")
assert_error_case("plain text", b"hello world not an image")
assert_error_case("corrupt png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)
assert_error_case("corrupt jpg", b"\xff\xd8\xff\xe0" + b"\x00" * 32)

with open(os.path.join(tmp_dir, "page.jpg"), "rb") as f:
    jpg_bytes = f.read()
assert_error_case("truncated jpg", jpg_bytes[:128])

with open(os.path.join(tmp_dir, "sample.gif"), "rb") as f:
    gif_bytes = f.read()
assert_error_case("unsupported gif", gif_bytes)

assert_error_case("oversized >3MiB", b"\x89PNG\r\n\x1a\n" + b"\x00" * (MAX_BYTES - 7))
assert_error_case("unexpected CLI arg", blank_bytes, args=[os.path.join(tmp_dir, "page.png")])

# 4. Verify StudyPage created no files in TMPDIR
leftovers = os.listdir(sandbox_tmp)
assert leftovers == [], f"expected no temp files created by StudyPage, found {leftovers!r}"
print("    OK (no storage): sandbox TMPDIR remained empty")
PY

echo "ALL CHECKS PASSED"
