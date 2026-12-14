import CoreGraphics
import Darwin
import Foundation
import ImageIO
import Vision

private let maxInputBytes = 3 * 1024 * 1024 // 3 MiB
private let readChunkBytes = 64 * 1024
private let maxPixelDimension = 10_000
private let maxTotalPixels = 36_000_000

private enum ImageFormat {
    case jpeg
    case png

    var typeIdentifierHint: CFString {
        switch self {
        case .jpeg:
            return "public.jpeg" as CFString
        case .png:
            return "public.png" as CFString
        }
    }
}

private struct SuccessOutput: Encodable {
    let lines: [String]
    let lineConfidence: [Double]
    let confidence: Double
}

private struct ErrorOutput: Encodable {
    let error: String
}

private enum StudyPageError: Error {
    case unexpectedArguments
    case stdinReadFailed
    case emptyInput
    case inputTooLarge
    case unsupportedFormat
    case malformedImage
    case imageTooLarge
    case recognitionFailed

    var message: String {
        switch self {
        case .unexpectedArguments:
            return "StudyPage accepts image bytes on stdin and takes no arguments."
        case .stdinReadFailed:
            return "Failed to read image data from stdin."
        case .emptyInput:
            return "Image input is empty."
        case .inputTooLarge:
            return "Image exceeds maximum size of 3 MiB."
        case .unsupportedFormat:
            return "Unsupported image format. Expected JPEG or PNG."
        case .malformedImage:
            return "Image data is malformed or corrupted."
        case .imageTooLarge:
            return "Image dimensions exceed supported limits."
        case .recognitionFailed:
            return "Text recognition failed."
        }
    }
}

private struct RecognizedLine {
    let text: String
    let confidence: Double
    let boundingBox: CGRect
}

private func writeJSONLine<T: Encodable>(_ payload: T) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.withoutEscapingSlashes]
    guard var data = try? encoder.encode(payload) else {
        let fallback = Data("{\"error\":\"Failed to encode OCR output.\"}\n".utf8)
        writeAllToStdout(fallback)
        return
    }
    data.append(0x0A) // '\n'
    writeAllToStdout(data)
}

private func writeAllToStdout(_ data: Data) {
    data.withUnsafeBytes { rawBuffer in
        guard let base = rawBuffer.baseAddress else { return }
        var totalWritten = 0
        let count = rawBuffer.count
        while totalWritten < count {
            let written = Darwin.write(
                STDOUT_FILENO,
                base.advanced(by: totalWritten),
                count - totalWritten
            )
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

private func readBoundedStdin() throws -> Data {
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: readChunkBytes)

    while true {
        let remainingAllowed = maxInputBytes - data.count
        // Read at most remainingAllowed + 1 bytes so we detect overflow without unbounded allocation.
        let toRead = min(readChunkBytes, remainingAllowed + 1)
        let bytesRead = buffer.withUnsafeMutableBytes { rawBuffer -> Int in
            guard let base = rawBuffer.baseAddress else { return 0 }
            return Darwin.read(STDIN_FILENO, base, toRead)
        }

        if bytesRead > 0 {
            if data.count + bytesRead > maxInputBytes {
                throw StudyPageError.inputTooLarge
            }
            data.append(contentsOf: buffer[0..<bytesRead])
        } else if bytesRead == 0 {
            break
        } else {
            if errno == EINTR {
                continue
            }
            throw StudyPageError.stdinReadFailed
        }
    }

    if data.isEmpty {
        throw StudyPageError.emptyInput
    }
    return data
}

private func detectImageFormat(_ data: Data) throws -> ImageFormat {
    let pngMagic: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    if data.count >= pngMagic.count && data.prefix(pngMagic.count).elementsEqual(pngMagic) {
        return .png
    }

    let jpegMagic: [UInt8] = [0xFF, 0xD8, 0xFF]
    if data.count >= jpegMagic.count && data.prefix(jpegMagic.count).elementsEqual(jpegMagic) {
        return .jpeg
    }

    throw StudyPageError.unsupportedFormat
}

private func decodeBoundedImage(from data: Data, format: ImageFormat) throws -> (CGImage, CGImagePropertyOrientation) {
    let sourceOptions: [CFString: Any] = [
        kCGImageSourceTypeIdentifierHint: format.typeIdentifierHint,
        kCGImageSourceShouldCache: false,
        kCGImageSourceShouldAllowFloat: false,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions as CFDictionary) else {
        throw StudyPageError.malformedImage
    }

    guard let sourceType = CGImageSourceGetType(source) else {
        throw StudyPageError.unsupportedFormat
    }
    let typeName = sourceType as String
    switch format {
    case .jpeg:
        guard typeName == "public.jpeg" else { throw StudyPageError.unsupportedFormat }
    case .png:
        guard typeName == "public.png" else { throw StudyPageError.unsupportedFormat }
    }

    guard CGImageSourceGetCount(source) >= 1 else {
        throw StudyPageError.malformedImage
    }

    let status = CGImageSourceGetStatusAtIndex(source, 0)
    guard status == .statusComplete else {
        throw StudyPageError.malformedImage
    }

    guard let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int,
          width > 0,
          height > 0 else {
        throw StudyPageError.malformedImage
    }

    if width > maxPixelDimension || height > maxPixelDimension {
        throw StudyPageError.imageTooLarge
    }
    let (pixelCount, overflow) = width.multipliedReportingOverflow(by: height)
    if overflow || pixelCount > maxTotalPixels {
        throw StudyPageError.imageTooLarge
    }

    let orientationRaw = (properties[kCGImagePropertyOrientation] as? UInt32) ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: orientationRaw) ?? .up

    let decodeOptions: [CFString: Any] = [
        kCGImageSourceShouldCache: false,
        kCGImageSourceShouldCacheImmediately: false,
        kCGImageSourceShouldAllowFloat: false,
    ]
    guard let cgImage = CGImageSourceCreateImageAtIndex(source, 0, decodeOptions as CFDictionary) else {
        throw StudyPageError.malformedImage
    }

    // Force full decode verification into a tiny check? ImageIO decodes lazily when drawn/passed to Vision,
    // so also verify pixel dimensions match and that the image is readable.
    guard cgImage.width == width, cgImage.height == height else {
        throw StudyPageError.malformedImage
    }

    return (cgImage, orientation)
}

private func orderTopDown(_ items: [RecognizedLine]) -> [RecognizedLine] {
    guard items.count > 1 else { return items }

    // Vision bounding boxes use normalized coordinates with origin at the bottom-left:
    // higher midY is closer to the top of the page, lower minX is closer to the left.
    let byTop = items.sorted { lhs, rhs in
        if lhs.boundingBox.midY != rhs.boundingBox.midY {
            return lhs.boundingBox.midY > rhs.boundingBox.midY
        }
        return lhs.boundingBox.minX < rhs.boundingBox.minX
    }

    var rows: [[RecognizedLine]] = []
    for item in byTop {
        if var currentRow = rows.last, let anchor = currentRow.first {
            let rowTolerance = max(anchor.boundingBox.height, item.boundingBox.height) * 0.45
            if abs(item.boundingBox.midY - anchor.boundingBox.midY) <= rowTolerance {
                currentRow.append(item)
                rows[rows.count - 1] = currentRow
                continue
            }
        }
        rows.append([item])
    }

    var ordered: [RecognizedLine] = []
    ordered.reserveCapacity(items.count)
    for row in rows {
        let sortedRow = row.sorted { lhs, rhs in
            if lhs.boundingBox.minX != rhs.boundingBox.minX {
                return lhs.boundingBox.minX < rhs.boundingBox.minX
            }
            return lhs.boundingBox.midY > rhs.boundingBox.midY
        }
        ordered.append(contentsOf: sortedRow)
    }
    return ordered
}

private func recognizeText(in image: CGImage, orientation: CGImagePropertyOrientation) throws -> SuccessOutput {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    request.automaticallyDetectsLanguage = false
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: image, orientation: orientation, options: [:])
    do {
        try handler.perform([request])
    } catch {
        throw StudyPageError.recognitionFailed
    }

    let observations = request.results ?? []
    var recognized: [RecognizedLine] = []
    recognized.reserveCapacity(observations.count)

    for observation in observations {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { continue }
        let rawConfidence = Double(candidate.confidence)
        let boundedConfidence = rawConfidence.isFinite ? min(max(rawConfidence, 0.0), 1.0) : 0.0
        recognized.append(
            RecognizedLine(
                text: text,
                confidence: boundedConfidence,
                boundingBox: observation.boundingBox
            )
        )
    }

    let ordered = orderTopDown(recognized)
    if ordered.isEmpty {
        return SuccessOutput(lines: [], lineConfidence: [], confidence: 0.0)
    }

    let totalConfidence = ordered.reduce(0.0) { $0 + $1.confidence }
    let averageConfidence = min(max(totalConfidence / Double(ordered.count), 0.0), 1.0)
    return SuccessOutput(
        lines: ordered.map(\.text),
        lineConfidence: ordered.map(\.confidence),
        confidence: averageConfidence
    )
}

@main
struct StudyPageCLI {
    static func main() {
        let exitCode: Int32 = autoreleasepool {
            do {
                if CommandLine.arguments.count > 1 {
                    throw StudyPageError.unexpectedArguments
                }
                let data = try readBoundedStdin()
                let format = try detectImageFormat(data)
                let (image, orientation) = try decodeBoundedImage(from: data, format: format)
                let output = try recognizeText(in: image, orientation: orientation)
                writeJSONLine(output)
                return 0
            } catch let error as StudyPageError {
                writeJSONLine(ErrorOutput(error: error.message))
                return 1
            } catch {
                writeJSONLine(ErrorOutput(error: StudyPageError.recognitionFailed.message))
                return 1
            }
        }
        Darwin.exit(exitCode)
    }
}
