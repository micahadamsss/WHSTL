import AppKit
import CoreImage

let pixels = 1024
let viewport = CGFloat(pixels)

struct Bloom {
  let frame: CGRect
  let stops: [(CGFloat, NSColor)]
  let opacity: CGFloat
}

func srgb(_ hex: UInt32, _ alpha: CGFloat) -> NSColor {
  NSColor(
    srgbRed: CGFloat((hex >> 16) & 0xff) / 255,
    green: CGFloat((hex >> 8) & 0xff) / 255,
    blue: CGFloat(hex & 0xff) / 255,
    alpha: alpha
  )
}

// Same rules as .ambient__bloom on a square window: percentages are of the viewport.
let bloomW = min(viewport * 0.76, 940)
let bloomH = min(viewport * 0.62, 760)

func placed(left: CGFloat? = nil, right: CGFloat? = nil, top: CGFloat? = nil, bottom: CGFloat? = nil) -> CGRect {
  let x: CGFloat
  if let left {
    x = left
  } else {
    x = viewport - bloomW - (right ?? 0)
  }
  let yTop: CGFloat
  if let top {
    yTop = top
  } else {
    yTop = viewport - bloomH - (bottom ?? 0)
  }
  // AppKit origin is the bottom-left. CSS top is measured from the top.
  let y = viewport - yTop - bloomH
  return CGRect(x: x, y: y, width: bloomW, height: bloomH)
}

let purple = Bloom(
  frame: placed(left: viewport * -0.14, bottom: viewport * -0.18),
  stops: [
    (0, srgb(0x8a3ec4, 1)),
    (0.34, srgb(0x310a57, 1)),
    (0.66, srgb(0x310a57, 0)),
  ],
  opacity: 1
)

let gold = Bloom(
  frame: placed(right: viewport * -0.12, top: viewport * -0.16),
  stops: [
    (0, srgb(0xffe7a3, 1)),
    (0.32, srgb(0xf5c65d, 1)),
    (0.62, srgb(0xf5c65d, 0)),
  ],
  opacity: 0.72
)

func renderBloom(_ bloom: Bloom) -> CIImage {
  let pad = 240
  let canvas = viewport + CGFloat(pad * 2)
  let width = Int(canvas)
  guard let context = CGContext(
    data: nil,
    width: width,
    height: width,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else {
    fatalError("context")
  }
  context.clear(CGRect(x: 0, y: 0, width: canvas, height: canvas))

  let frame = bloom.frame.offsetBy(dx: CGFloat(pad), dy: CGFloat(pad))
  let center = CGPoint(x: frame.midX, y: frame.midY)
  let radius = hypot(frame.width / 2, frame.height / 2)
  let colors = bloom.stops.map { $0.1.cgColor } as CFArray
  let locations = bloom.stops.map { $0.0 }
  guard let gradient = CGGradient(
    colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
    colors: colors,
    locations: locations
  ) else {
    fatalError("gradient")
  }

  context.saveGState()
  context.addEllipse(in: frame)
  context.clip()
  context.drawRadialGradient(
    gradient,
    startCenter: center,
    startRadius: 0,
    endCenter: center,
    endRadius: radius,
    options: []
  )
  context.restoreGState()

  guard let cg = context.makeImage() else {
    fatalError("cgimage")
  }
  var ci = CIImage(cgImage: cg)
  ci = ci.applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: 78])
  if bloom.opacity < 1 {
    ci = ci.applyingFilter("CIColorMatrix", parameters: [
      "inputAVector": CIVector(x: 0, y: 0, z: 0, w: bloom.opacity)
    ])
  }
  return ci.transformed(by: CGAffineTransform(translationX: CGFloat(-pad), y: CGFloat(-pad)))
}

let black = CIImage(color: CIColor(red: 0, green: 0, blue: 0, alpha: 1))
  .cropped(to: CGRect(x: 0, y: 0, width: viewport, height: viewport))

let purpleImage = renderBloom(purple).cropped(to: black.extent)
let goldImage = renderBloom(gold).cropped(to: black.extent)
let composed = goldImage.composited(over: purpleImage).composited(over: black)

let output = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.sRGB)!])
guard let cg = output.createCGImage(composed, from: composed.extent) else {
  fatalError("render")
}

let rep = NSBitmapImageRep(cgImage: cg)
rep.size = NSSize(width: pixels, height: pixels)
guard let data = rep.representation(using: .png, properties: [.compressionFactor: 1]) else {
  fatalError("png")
}

let destination = CommandLine.arguments[1]
try data.write(to: URL(fileURLWithPath: destination))
print(destination)
