// Portable fallback for older macOS versions and Windows.
import AppKit

let canvas = 1024
let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: canvas, pixelsHigh: canvas,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
)!
let drawing = NSGraphicsContext(bitmapImageRep: bitmap)!
let context = drawing.cgContext
let space = CGColorSpace(name: CGColorSpace.sRGB)!

func color(_ red: CGFloat, _ green: CGFloat, _ blue: CGFloat, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: red, green: green, blue: blue, alpha: alpha)
}

let bounds = CGRect(x: 72, y: 72, width: 880, height: 880)
let tile = CGPath(roundedRect: bounds, cornerWidth: 197, cornerHeight: 197, transform: nil)
context.saveGState()
context.addPath(tile)
context.clip()
let colorStops = [
    color(0.205, 0.177, 0.377),
    color(0.115, 0.099, 0.245),
    color(0.055, 0.051, 0.131),
]
let gradient = CGGradient(colorsSpace: space, colors: colorStops as CFArray, locations: [0, 0.5, 1])!
context.drawLinearGradient(
    gradient, start: CGPoint(x: 110, y: 950), end: CGPoint(x: 870, y: 120),
    options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
)
context.restoreGState()

let rim = CGPath(
    roundedRect: bounds.insetBy(dx: 3, dy: 3),
    cornerWidth: 194, cornerHeight: 194, transform: nil
)
context.addPath(rim)
context.setStrokeColor(color(0.81, 0.79, 1, 0.15))
context.setLineWidth(6)
context.strokePath()

context.setShadow(offset: CGSize(width: 0, height: -8), blur: 22, color: color(0, 0, 0, 0.3))
context.setLineCap(.round)
context.setLineWidth(68)

func line(from start: CGFloat, to end: CGFloat, at y: CGFloat, ink: CGColor) {
    context.setStrokeColor(ink)
    context.move(to: CGPoint(x: start, y: y))
    context.addLine(to: CGPoint(x: end, y: y))
    context.strokePath()
}

let porcelain = color(0.957, 0.945, 1)
line(from: 327, to: 697, at: 650, ink: porcelain)
line(from: 419, to: 697, at: 512, ink: color(0.718, 0.667, 0.996))
line(from: 327, to: 604, at: 374, ink: porcelain)

let output = URL(fileURLWithPath: CommandLine.arguments[1])
try bitmap.representation(using: .png, properties: [:])!.write(to: output)
