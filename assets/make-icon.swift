// 生成 Gyuan Code 应用图标 master png（1024x1024）。
// 设计：深色圆角渐变背景 + 青色 ✻ 主符号 + 底部 GYUAN 字样，呼应终端 banner。
import Cocoa

let size = 1024
let rep = NSBitmapImageRep(
  bitmapDataPlanes: nil,
  pixelsWide: size, pixelsHigh: size,
  bitsPerSample: 8, samplesPerPixel: 4,
  hasAlpha: true, isPlanar: false,
  colorSpaceName: .deviceRGB,
  bytesPerRow: 0, bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext

let full = NSRect(x: 0, y: 0, width: size, height: size)

// macOS 图标留白：内容画在带内边距的圆角矩形上
let inset: CGFloat = 80
let body = full.insetBy(dx: inset, dy: inset)
let radius: CGFloat = 224
let path = NSBezierPath(roundedRect: body, xRadius: radius, yRadius: radius)
path.addClip()

// 背景渐变：深蓝 → 深紫
let grad = NSGradient(colors: [
  NSColor(calibratedRed: 0.09, green: 0.10, blue: 0.20, alpha: 1),
  NSColor(calibratedRed: 0.17, green: 0.10, blue: 0.28, alpha: 1),
])!
grad.draw(in: body, angle: -90)

// 顶部高光，增加质感
let glow = NSGradient(colors: [
  NSColor(white: 1, alpha: 0.10),
  NSColor(white: 1, alpha: 0.0),
])!
glow.draw(in: NSRect(x: body.minX, y: body.midY, width: body.width, height: body.height / 2), angle: -90)

// 主符号 ✻（青色），居中偏上
let star = "✻"
let starFont = NSFont.systemFont(ofSize: 560, weight: .medium)
let starAttrs: [NSAttributedString.Key: Any] = [
  .font: starFont,
  .foregroundColor: NSColor(calibratedRed: 0.30, green: 0.85, blue: 0.82, alpha: 1.0),
]
let starSize = star.size(withAttributes: starAttrs)
let starPoint = NSPoint(x: (CGFloat(size) - starSize.width) / 2, y: CGFloat(size) / 2 - starSize.height / 2 + 90)
star.draw(at: starPoint, withAttributes: starAttrs)

// 底部字样 GYUAN
let label = "GYUAN"
let labelFont = NSFont.systemFont(ofSize: 132, weight: .bold)
let labelAttrs: [NSAttributedString.Key: Any] = [
  .font: labelFont,
  .foregroundColor: NSColor(white: 0.96, alpha: 0.95),
  .kern: 14,
]
let labelSize = label.size(withAttributes: labelAttrs)
let labelPoint = NSPoint(x: (CGFloat(size) - labelSize.width) / 2 + 7, y: body.minY + 116)
label.draw(at: labelPoint, withAttributes: labelAttrs)

ctx.flush()
NSGraphicsContext.restoreGraphicsState()

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon-master.png"
guard let data = rep.representation(using: .png, properties: [:]) else {
  FileHandle.standardError.write("PNG 编码失败\n".data(using: .utf8)!)
  exit(1)
}
try! data.write(to: URL(fileURLWithPath: out))
print("已生成 \(out)")
