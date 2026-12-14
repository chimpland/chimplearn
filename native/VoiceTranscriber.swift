import AVFoundation
import CoreMedia
import Darwin
import Foundation
import Speech

// MARK: - Protocol Output

private struct ReadyEvent: Encodable {
    let type = "ready"
}

private struct PartialEvent: Encodable {
    let type = "partial"
    let text: String
}

private struct FinalEvent: Encodable {
    let type = "final"
    let text: String
}

private struct ErrorEvent: Encodable {
    let type = "error"
    let message: String
}

private final class JSONLineWriter: @unchecked Sendable {
    private let lock = NSLock()
    private let encoder: JSONEncoder = {
        let enc = JSONEncoder()
        enc.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
        return enc
    }()

    func emitReady() {
        writeLine(ReadyEvent())
    }

    func emitPartial(_ text: String) {
        writeLine(PartialEvent(text: text))
    }

    func emitFinal(_ text: String) {
        writeLine(FinalEvent(text: text))
    }

    func emitError(_ message: String) {
        writeLine(ErrorEvent(message: message))
    }

    private func writeLine<T: Encodable>(_ value: T) {
        lock.lock()
        defer { lock.unlock() }

        guard var data = try? encoder.encode(value) else {
            return
        }
        data.append(0x0A) // '\n'

        data.withUnsafeBytes { rawBuffer in
            guard let base = rawBuffer.baseAddress else { return }
            var totalWritten = 0
            let count = rawBuffer.count
            while totalWritten < count {
                let written = Darwin.write(STDOUT_FILENO, base.advanced(by: totalWritten), count - totalWritten)
                if written > 0 {
                    totalWritten += written
                } else if written < 0 && errno == EINTR {
                    continue
                } else {
                    break
                }
            }
        }
    }
}

// MARK: - CLI Configuration & Errors

private struct CLIConfig: Sendable {
    let localeIdentifier: String
    let allowAssetDownload: Bool

    static func parse(arguments: [String], environment: [String: String]) -> CLIConfig {
        var localeIdentifier: String?
        var allowDownload = environment["VOICE_TRANSCRIBER_NO_DOWNLOAD"] != "1"

        for arg in arguments.dropFirst() {
            if arg == "--no-download" {
                allowDownload = false
            } else if arg == "--help" || arg == "-h" {
                let usage = "Usage: VoiceTranscriber [BCP47-locale] [--no-download]\nReads continuous raw signed 16-bit little-endian 16 kHz mono PCM on stdin and writes JSON lines on stdout.\n"
                if let data = usage.data(using: .utf8) {
                    FileHandle.standardError.write(data)
                }
                Darwin.exit(0)
            } else if !arg.hasPrefix("-"), localeIdentifier == nil {
                localeIdentifier = arg
            }
        }

        let trimmed = localeIdentifier?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return CLIConfig(
            localeIdentifier: trimmed.isEmpty ? "en-US" : trimmed,
            allowAssetDownload: allowDownload
        )
    }
}

private enum TranscriberError: LocalizedError {
    case unavailable
    case unsupportedLocale(requested: String)
    case assetUnsupported(locale: String)
    case assetNotInstalled(locale: String)
    case assetInstallFailed(locale: String, underlying: Error)
    case incompatibleAudioFormat(String)
    case stdinReadFailed(code: Int32)

    var errorDescription: String? {
        switch self {
        case .unavailable:
            return "On-device SpeechTranscriber is not available on this Mac."
        case .unsupportedLocale(let requested):
            return "Unsupported speech transcription locale '\(requested)'."
        case .assetUnsupported(let locale):
            return "On-device speech recognition assets are unsupported for locale '\(locale)' on this device."
        case .assetNotInstalled(let locale):
            return "On-device speech recognition assets for locale '\(locale)' are not installed (download disabled)."
        case .assetInstallFailed(let locale, let underlying):
            return "Failed to download and install on-device speech recognition assets for locale '\(locale)': \(underlying.localizedDescription)"
        case .incompatibleAudioFormat(let detail):
            return "Unable to configure audio format for SpeechAnalyzer: \(detail)"
        case .stdinReadFailed(let code):
            return "Failed reading PCM audio from stdin: \(String(cString: strerror(code))) (errno \(code))."
        }
    }
}

// MARK: - Format Helper & Stdin PCM Pump

private func formatsMatch(_ lhs: AVAudioFormat, _ rhs: AVAudioFormat) -> Bool {
    lhs.commonFormat == rhs.commonFormat
        && lhs.sampleRate == rhs.sampleRate
        && lhs.channelCount == rhs.channelCount
        && lhs.isInterleaved == rhs.isInterleaved
}

private final class AtomicFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false

    func set() {
        lock.lock()
        value = true
        lock.unlock()
    }

    var isSet: Bool {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
}

private final class StdinPCMReader: @unchecked Sendable {
    private let inputFormat: AVAudioFormat
    private let targetFormat: AVAudioFormat
    private let converter: AVAudioConverter?
    private let continuation: AsyncStream<AnalyzerInput>.Continuation
    private let stopFlag = AtomicFlag()
    private let onError: @Sendable (Error) -> Void
    private let queue = DispatchQueue(label: "ai.learnharness.voice-transcriber.stdin", qos: .userInitiated)

    // 100 ms of 16 kHz mono s16le = 1600 frames * 2 bytes = 3200 bytes.
    // On a real-time pipe, POSIX read() returns immediately with whatever frames arrived.
    private let readChunkBytes = 3200

    init(
        inputFormat: AVAudioFormat,
        targetFormat: AVAudioFormat,
        continuation: AsyncStream<AnalyzerInput>.Continuation,
        onError: @escaping @Sendable (Error) -> Void
    ) throws {
        self.inputFormat = inputFormat
        self.targetFormat = targetFormat
        self.continuation = continuation
        self.onError = onError

        if formatsMatch(inputFormat, targetFormat) {
            self.converter = nil
        } else {
            guard let audioConverter = AVAudioConverter(from: inputFormat, to: targetFormat) else {
                throw TranscriberError.incompatibleAudioFormat(
                    "Could not create AVAudioConverter from \(inputFormat) to \(targetFormat)."
                )
            }
            self.converter = audioConverter
        }
    }

    func start() {
        queue.async { [self] in
            self.readLoop()
        }
    }

    func stop() {
        stopFlag.set()
    }

    private func readLoop() {
        defer {
            continuation.finish()
        }

        var rawBuffer = [UInt8](repeating: 0, count: readChunkBytes)
        var hasCarryByte = false
        var carryByte: UInt8 = 0
        var stagedBytes = [UInt8]()
        stagedBytes.reserveCapacity(readChunkBytes + 2)

        while !stopFlag.isSet {
            let bytesRead = rawBuffer.withUnsafeMutableBytes { ptr -> Int in
                guard let base = ptr.baseAddress else { return 0 }
                return Darwin.read(STDIN_FILENO, base, ptr.count)
            }

            if bytesRead > 0 {
                stagedBytes.removeAll(keepingCapacity: true)
                if hasCarryByte {
                    stagedBytes.append(carryByte)
                    hasCarryByte = false
                }
                stagedBytes.append(contentsOf: rawBuffer[0..<bytesRead])

                let usableBytes = stagedBytes.count & ~1
                if stagedBytes.count % 2 == 1 {
                    carryByte = stagedBytes[stagedBytes.count - 1]
                    hasCarryByte = true
                }

                if usableBytes == 0 {
                    continue
                }

                let frameCount = AVAudioFrameCount(usableBytes / 2)
                guard let pcmBuffer = makeInputBuffer(from: stagedBytes, frameCount: frameCount) else {
                    continue
                }

                if !emitConvertedOrRaw(pcmBuffer) {
                    return
                }
            } else if bytesRead == 0 {
                // Clean EOF: flush any buffered resampler tail if converting.
                flushConverterIfNeeded()
                return
            } else {
                let err = errno
                if err == EINTR {
                    continue
                }
                if !stopFlag.isSet {
                    onError(TranscriberError.stdinReadFailed(code: err))
                }
                return
            }
        }
    }

    private func makeInputBuffer(from bytes: [UInt8], frameCount: AVAudioFrameCount) -> AVAudioPCMBuffer? {
        guard let buffer = AVAudioPCMBuffer(pcmFormat: inputFormat, frameCapacity: frameCount) else {
            return nil
        }
        buffer.frameLength = frameCount
        guard let dst = buffer.int16ChannelData?[0] else {
            return nil
        }
        bytes.withUnsafeBytes { raw in
            if let src = raw.baseAddress {
                memcpy(dst, src, Int(frameCount) * MemoryLayout<Int16>.size)
            }
        }
        return buffer
    }

    private func emitConvertedOrRaw(_ inputBuffer: AVAudioPCMBuffer) -> Bool {
        guard let converter else {
            continuation.yield(AnalyzerInput(buffer: inputBuffer))
            return true
        }

        let ratio = targetFormat.sampleRate / inputFormat.sampleRate
        let estimatedFrames = AVAudioFrameCount(ceil(Double(inputBuffer.frameLength) * ratio)) + 64
        guard let outputBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: max(estimatedFrames, 64)) else {
            return true
        }

        var suppliedInput = false
        var conversionError: NSError?
        let status = converter.convert(to: outputBuffer, error: &conversionError) { _, outStatus in
            if suppliedInput {
                outStatus.pointee = .noDataNow
                return nil
            }
            suppliedInput = true
            outStatus.pointee = .haveData
            return inputBuffer
        }

        if let conversionError {
            onError(conversionError)
            return false
        }
        if status == .error {
            onError(TranscriberError.incompatibleAudioFormat("AVAudioConverter returned an error status while converting PCM audio."))
            return false
        }

        if (status == .haveData || status == .inputRanDry) && outputBuffer.frameLength > 0 {
            continuation.yield(AnalyzerInput(buffer: outputBuffer))
        }
        return true
    }

    private func flushConverterIfNeeded() {
        guard let converter else { return }

        while !stopFlag.isSet {
            guard let outputBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: 2048) else {
                return
            }
            var conversionError: NSError?
            let status = converter.convert(to: outputBuffer, error: &conversionError) { _, outStatus in
                outStatus.pointee = .endOfStream
                return nil
            }
            if conversionError != nil {
                return
            }
            if outputBuffer.frameLength > 0 {
                continuation.yield(AnalyzerInput(buffer: outputBuffer))
            }
            if status == .endOfStream || outputBuffer.frameLength == 0 {
                return
            }
        }
    }
}

// MARK: - Main Entrypoint

@main
struct VoiceTranscriberCLI {
    static func main() async {
        // Ignore SIGPIPE so a closed stdout pipe does not terminate abruptly mid-cleanup.
        Darwin.signal(SIGPIPE, SIG_IGN)
        Darwin.setvbuf(stdout, nil, _IONBF, 0)

        let writer = JSONLineWriter()
        let config = CLIConfig.parse(
            arguments: CommandLine.arguments,
            environment: ProcessInfo.processInfo.environment
        )

        do {
            try await run(config: config, writer: writer)
        } catch {
            writer.emitError(describeError(error))
            Darwin.exit(1)
        }
    }

    private static func run(config: CLIConfig, writer: JSONLineWriter) async throws {
        guard SpeechTranscriber.isAvailable else {
            throw TranscriberError.unavailable
        }

        let requestedLocale = Locale(identifier: config.localeIdentifier)
        guard let resolvedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: requestedLocale) else {
            throw TranscriberError.unsupportedLocale(requested: config.localeIdentifier)
        }

        // progressiveTranscription enables [.volatileResults, .fastResults] for low-latency
        // interim partials and prompt finalization across silences in long-running dictation.
        let transcriber = SpeechTranscriber(
            locale: resolvedLocale,
            preset: .progressiveTranscription
        )

        try await ensureAssetsReady(
            for: transcriber,
            locale: resolvedLocale,
            allowDownload: config.allowAssetDownload
        )

        guard let inputFormat = AVAudioFormat(
            commonFormat: .pcmFormatInt16,
            sampleRate: 16_000,
            channels: 1,
            interleaved: true
        ) else {
            throw TranscriberError.incompatibleAudioFormat("Could not initialize 16 kHz mono Int16 format.")
        }

        let targetFormat: AVAudioFormat
        if let best = await SpeechAnalyzer.bestAvailableAudioFormat(
            compatibleWith: [transcriber],
            considering: inputFormat
        ) {
            targetFormat = best
        } else if let bestFallback = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) {
            targetFormat = bestFallback
        } else if let firstCompatible = await transcriber.availableCompatibleAudioFormats.first {
            targetFormat = firstCompatible
        } else {
            throw TranscriberError.incompatibleAudioFormat("SpeechTranscriber reported no compatible audio formats.")
        }

        let analyzerOptions = SpeechAnalyzer.Options(
            priority: .userInitiated,
            modelRetention: .processLifetime
        )
        let analyzer = SpeechAnalyzer(modules: [transcriber], options: analyzerOptions)
        try await analyzer.prepareToAnalyze(in: targetFormat)

        let (inputStream, inputContinuation) = AsyncStream<AnalyzerInput>.makeStream()
        let stdinErrorBox = ErrorBox()
        let reader = try StdinPCMReader(
            inputFormat: inputFormat,
            targetFormat: targetFormat,
            continuation: inputContinuation,
            onError: { err in
                stdinErrorBox.store(err)
            }
        )

        let resultsTask = Task {
            var lastPartialText: String?
            var lastFinalRange: CMTimeRange?
            var lastFinalText: String?

            do {
                for try await result in transcriber.results {
                    let text = String(result.text.characters)
                        .trimmingCharacters(in: .whitespacesAndNewlines)

                    guard !text.isEmpty else {
                        continue
                    }

                    if result.isFinal {
                        if let prevRange = lastFinalRange,
                           prevRange == result.range,
                           lastFinalText == text {
                            continue
                        }
                        lastFinalRange = result.range
                        lastFinalText = text
                        lastPartialText = nil
                        writer.emitFinal(text)
                    } else {
                        if text != lastPartialText {
                            lastPartialText = text
                            writer.emitPartial(text)
                        }
                    }
                }
            } catch {
                // Unblock the input stream immediately if recognition fails mid-stream.
                reader.stop()
                inputContinuation.finish()
                throw error
            }
        }

        let analysisTask = Task { () -> CMTime? in
            try await analyzer.analyzeSequence(inputStream)
        }

        reader.start()
        writer.emitReady()

        do {
            let lastSampleTime = try await analysisTask.value
            if let readError = stdinErrorBox.load() {
                await analyzer.cancelAndFinishNow()
                resultsTask.cancel()
                throw readError
            }

            if let lastSampleTime {
                try await analyzer.finalizeAndFinish(through: lastSampleTime)
                try await resultsTask.value
            } else {
                // Clean EOF with zero audio samples received.
                await analyzer.cancelAndFinishNow()
                resultsTask.cancel()
                do {
                    try await resultsTask.value
                } catch is CancellationError {
                    // Expected when cancelling an empty session.
                }
            }
        } catch {
            reader.stop()
            inputContinuation.finish()
            await analyzer.cancelAndFinishNow()
            resultsTask.cancel()
            throw error
        }
    }

    private static func ensureAssetsReady(
        for transcriber: SpeechTranscriber,
        locale: Locale,
        allowDownload: Bool
    ) async throws {
        let status = await AssetInventory.status(forModules: [transcriber])
        if status == .unsupported {
            throw TranscriberError.assetUnsupported(locale: locale.identifier)
        }

        if status == .installed {
            return
        }

        // assetInstallationRequest returns nil when the required on-device model assets
        // are already installed locally (even if status reports .supported before reservation).
        let installRequest: AssetInstallationRequest?
        do {
            installRequest = try await AssetInventory.assetInstallationRequest(supporting: [transcriber])
        } catch {
            throw TranscriberError.assetInstallFailed(locale: locale.identifier, underlying: error)
        }

        guard let installRequest else {
            return
        }

        guard allowDownload else {
            throw TranscriberError.assetNotInstalled(locale: locale.identifier)
        }

        // Reserve the locale if possible before downloading; non-fatal if reservation limit is reached.
        _ = try? await AssetInventory.reserve(locale: locale)

        do {
            try await installRequest.downloadAndInstall()
        } catch {
            throw TranscriberError.assetInstallFailed(locale: locale.identifier, underlying: error)
        }
    }

    private static func describeError(_ error: Error) -> String {
        if let localized = error as? LocalizedError, let description = localized.errorDescription {
            return description
        }
        if let speechError = error as? SFSpeechError {
            switch speechError.code {
            case .noModel:
                return "No on-device speech recognition model is available for the requested locale (\(speechError.localizedDescription))."
            case .assetLocaleNotAllocated:
                return "On-device speech recognition locale asset is not allocated (\(speechError.localizedDescription))."
            case .tooManyAssetLocalesAllocated:
                return "Maximum number of reserved on-device speech recognition locales reached (\(speechError.localizedDescription))."
            case .cannotAllocateUnsupportedLocale:
                return "Requested locale is not supported for on-device speech recognition asset allocation (\(speechError.localizedDescription))."
            case .insufficientResources:
                return "Insufficient system resources for on-device speech recognition (\(speechError.localizedDescription))."
            case .incompatibleAudioFormats, .unexpectedAudioFormat:
                return "Audio format mismatch in SpeechAnalyzer (\(speechError.localizedDescription))."
            default:
                return "Speech recognition error: \(speechError.localizedDescription)"
            }
        }
        return error.localizedDescription
    }
}

private final class ErrorBox: @unchecked Sendable {
    private let lock = NSLock()
    private var error: Error?

    func store(_ err: Error) {
        lock.lock()
        if error == nil {
            error = err
        }
        lock.unlock()
    }

    func load() -> Error? {
        lock.lock()
        defer { lock.unlock() }
        return error
    }
}
