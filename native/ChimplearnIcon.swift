import AppKit

// The Chimp app family uses the same 32-unit face at every resolution.
// Draw each size directly so the cap and smile survive at menu size.
func icon(_ pixels: Int) -> Data {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let graphics = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = graphics
    defer { NSGraphicsContext.restoreGraphicsState() }
    let c = graphics.cgContext
    let side = CGFloat(pixels)
    let rect = CGRect(x: 0, y: 0, width: side, height: side)
    c.clear(rect)
    let ink = NSColor(srgbRed: 0.055, green: 0.055, blue: 0.055, alpha: 1).cgColor
    let white = NSColor.white.cgColor
    let gold = NSColor(srgbRed: 1, green: 0.766, blue: 0.343, alpha: 1).cgColor
    c.setFillColor(ink)
    c.addPath(CGPath(roundedRect: rect.insetBy(dx: side * 0.055, dy: side * 0.055),
                     cornerWidth: side * 0.19, cornerHeight: side * 0.19, transform: nil))
    c.fillPath()
    let scale = side * 0.835 / 32
    c.translateBy(x: side / 2, y: side / 2)
    c.scaleBy(x: scale, y: -scale)
    c.translateBy(x: -16, y: -16)
    c.setLineJoin(.round)
    c.setLineCap(.round)
    let tiny = pixels <= 32
    func ellipse(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat) {
        c.fillEllipse(in: CGRect(x: x-rx, y: y-ry, width: 2*rx, height: 2*ry))
    }
    func outlined(_ p: CGPath, fill: CGColor, margin: CGFloat) {
        c.setStrokeColor(ink)
        c.setLineWidth(margin * 2)
        c.addPath(p)
        c.strokePath()
        c.setFillColor(fill)
        c.addPath(p)
        c.fillPath()
    }
    c.setFillColor(white)
    ellipse(7, 17.5, 4.5, 4.5)
    ellipse(25, 17.5, 4.5, 4.5)
    ellipse(16, 19.5, 9, 9)
    c.setFillColor(ink)
    ellipse(16, 24.5, 6.5, 5)
    ellipse(12.5, 18, 1.4, 1.4)
    ellipse(19.5, 18, 1.4, 1.4)
    c.setStrokeColor(white)
    c.setLineWidth(tiny ? 1.65 : 1.3)
    c.move(to: CGPoint(x: 13, y: 26))
    c.addQuadCurve(to: CGPoint(x: 19, y: 26), control: CGPoint(x: 16, y: 28.4))
    c.strokePath()

    // The cap sits along the arc of the head. Its right corner carries
    // one short tassel, leaving the ears and the face clear.
    c.translateBy(x: 14.75, y: 9.55)
    c.rotate(by: -.pi / 17)
    c.translateBy(x: -16, y: -10)
    let band = CGMutablePath()
    band.move(to: CGPoint(x: 8.65, y: 8.9))
    band.addLine(to: CGPoint(x: 8.65, y: 14.35))
    band.addQuadCurve(to: CGPoint(x: 23.35, y: 14.35), control: CGPoint(x: 16, y: 11.7))
    band.addLine(to: CGPoint(x: 23.35, y: 8.9))
    band.closeSubpath()
    outlined(band, fill: white, margin: tiny ? 1.25 : 0.85)
    let board = CGMutablePath()
    board.move(to: CGPoint(x: 3.7, y: 8.35))
    board.addLine(to: CGPoint(x: 16, y: 3.75))
    board.addLine(to: CGPoint(x: 28.3, y: 8.35))
    board.addLine(to: CGPoint(x: 16, y: 11.8))
    board.closeSubpath()
    outlined(board, fill: white, margin: tiny ? 1.45 : 0.93)
    c.setStrokeColor(white)
    c.setLineWidth(0.52)
    c.addPath(board)
    c.strokePath()
    c.translateBy(x: 27.2, y: 8.5)
    c.rotate(by: .pi / 17)
    let tassel = CGMutablePath()
    tassel.move(to: CGPoint(x: -0.66, y: 3.1))
    tassel.addQuadCurve(to: CGPoint(x: 0.66, y: 3.1), control: CGPoint(x: 0, y: 2.2))
    tassel.addLine(to: CGPoint(x: 1.24, y: 5.9))
    tassel.addQuadCurve(to: CGPoint(x: -1.24, y: 5.9), control: CGPoint(x: 0, y: 6.5))
    tassel.closeSubpath()
    outlined(tassel, fill: gold, margin: 0.7)
    c.setStrokeColor(gold)
    c.setLineWidth(1.1)
    c.move(to: .zero)
    c.addLine(to: CGPoint(x: 0, y: 3.3))
    c.strokePath()
    return bitmap.representation(using: .png, properties: [:])!
}

let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for density in 1...2 {
        let suffix = density == 1 ? "" : "@2x"
        try icon(size * density).write(to: directory.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}
