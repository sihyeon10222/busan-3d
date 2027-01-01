// Safari와 같은 WebKit 창에서 앱을 열고, 실제로 화면에 나가는 그림을 초당 백 장 넘게 잡아 빈 장을 센다. 크롬에서 나오지 않는 깜빡임을 본다.
// 창은 바탕화면 바로 위에 뜨고 마우스를 받지 않는다. WIGGLE=1이면 창의 크기를 오르내린다.
// 실행: swiftc -O test/support/webkit-view.swift -o <자리>/wk && <자리>/wk http://127.0.0.1:5178/ 20 <결과 폴더> [열린 뒤 실행할 JS 파일 또는 -]
import Cocoa
import WebKit
let args = CommandLine.arguments
let url = URL(string: args[1])!, secs = Double(args[2])!, out = args[3]
let js = args.count > 4 && args[4] != "-" ? (try! String(contentsOfFile: args[4], encoding: .utf8)) : ""
typealias Cap = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage")
let cap = sym.map { unsafeBitCast($0, to: Cap.self) }
final class D: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  var w: NSWindow!, v: WKWebView!, rows: [[Float]] = [], times: [Double] = [], blank = 0, pics: [(Int, CGImage)] = [], t0 = 0.0, seen = 0
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print("JS:", m.body); fflush(stdout) }
  func applicationDidFinishLaunching(_ n: Notification) {
    let c = WKWebViewConfiguration()
    c.websiteDataStore = .nonPersistent()
    c.preferences.setValue(true, forKey: "developerExtrasEnabled")
    c.userContentController.add(self, name: "log")
    c.userContentController.addUserScript(WKUserScript(source: "window.onerror=(m)=>webkit.messageHandlers.log.postMessage('error '+m);for(const k of ['error','warn']){const o=console[k];console[k]=(...a)=>{webkit.messageHandlers.log.postMessage(k+' '+a.map(String).join(' ').slice(0,300));o.apply(console,a)}}", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    w = NSWindow(contentRect: NSRect(x: 40, y: 60, width: 1000, height: 620), styleMask: [.titled], backing: .buffered, defer: false)
    w.title = "부산 3D 깜빡임 시험"
    w.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1); w.ignoresMouseEvents = true; w.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
    v = WKWebView(frame: w.contentView!.bounds, configuration: c); v.autoresizingMask = [.width, .height]
    w.contentView!.addSubview(v); let sel = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:"); if v.responds(to: sel) { typealias F = @convention(c) (AnyObject, Selector, Bool) -> Void; unsafeBitCast(v.method(for: sel), to: F.self)(v, sel, false) } else { print("가림 감지를 끄지 못함") }; w.orderFrontRegardless(); v.load(URLRequest(url: url)); wait(0)
  }
  func wait(_ n: Int) {
    v.evaluateJavaScript("JSON.stringify([!!navigator.gpu, !!(window.__busan&&__busan.opened&&__busan.ready), window.__busan?__busan.webgpu:null])") { r, _ in
      let s = r as? String ?? ""
      if s.contains(",true,") || n > 240 { print("준비", s, Double(n) / 2); fflush(stdout)
        self.v.evaluateJavaScript(js.isEmpty ? "1" : js + ";1") { _, e in if let e { print("JS 오류", e) } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { self.start() }
      } else { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.wait(n + 1) } }
    }
  }
  func start() { if ProcessInfo.processInfo.environment["WIGGLE"] != nil { var k = 0; Timer.scheduledTimer(withTimeInterval: 0.6, repeats: true) { _ in k += 1; self.w.setContentSize(NSSize(width: 1000, height: k % 2 == 0 ? 620 : 560)) } }; t0 = CACurrentMediaTime(); print("시작, 창", w.windowNumber, "잡기", cap != nil); tick() }
  func tick() {
    let now = CACurrentMediaTime() - t0
    if now > secs { finish(); return }
    if let im = cap?(.null, 8, UInt32(w.windowNumber), 1 | 16)?.takeRetainedValue() {
      let W = 32, H = 18, S = 8
      var px = [UInt8](repeating: 0, count: W * S * H * S * 4)
      px.withUnsafeMutableBytes { b in
        let g = CGContext(data: b.baseAddress, width: W * S, height: H * S, bitsPerComponent: 8, bytesPerRow: W * S * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        g.interpolationQuality = .medium; g.draw(im, in: CGRect(x: 0, y: 0, width: W * S, height: H * S)) }
      var r = [Float](repeating: 0, count: W * H)
      for y in 0 ..< H * S { for x in 0 ..< W * S { let k = (y * W * S + x) * 4; r[(y / S) * W + x / S] += (Float(px[k]) * 0.299 + Float(px[k + 1]) * 0.587 + Float(px[k + 2]) * 0.114) / Float(S * S) } }
      let mid = (8 ..< 15).flatMap { y in (4 ..< 26).map { r[y * W + $0] } }; let mm = mid.reduce(0, +) / Float(mid.count); let sd = (mid.map { ($0 - mm) * ($0 - mm) }.reduce(0, +) / Float(mid.count)).squareRoot()
      let empty = sd < 9 && mm > 130
      if empty { blank += 1; if pics.count < 24 { pics.append((rows.count, im)) } } else if let l = rows.last { let d = zip(l, r).map { abs($0 - $1) }.reduce(0, +) / Float(W * H); if d > 8 && pics.count < 12 { pics.append((rows.count, im)) } } else { pics.append((0, im)) }
      rows.append(r); times.append(now)
    }
    DispatchQueue.main.async { self.tick() }
  }
  func finish() {
    var jumps = 0, back = 0, worst: Float = 0, distinct = 1
    for i in 1 ..< max(1, rows.count) {
      let d = zip(rows[i], rows[i - 1]).map { abs($0 - $1) }.reduce(0, +) / 576
      if d > 0.02 { distinct += 1 }; if d > 2.5 { jumps += 1 }; worst = max(worst, d)
      if i + 1 < rows.count { var s: Float = 0; for k in 0 ..< 576 { let a = rows[i][k] - rows[i - 1][k], c = rows[i][k] - rows[i + 1][k]; if a * c > 0 { s += min(abs(a), abs(c)) } }; if s / 576 > 1.5 { back += 1 } }
    }
    let m = rows.map { $0.reduce(0, +) / 576 }
    print("빈 장 \(blank) 잡은 장 \(rows.count) 바뀐 장 \(distinct) 크게 바뀐 장 \(jumps) 튀었다 돌아온 장 \(back) 가장 큰 차 \(worst) 평균 \(m.min() ?? 0)~\(m.max() ?? 0)")
    for (i, im) in pics { let r = NSBitmapImageRep(cgImage: im); try? r.representation(using: .jpeg, properties: [.compressionFactor: 0.7])!.write(to: URL(fileURLWithPath: "\(out)/wk_\(i).jpg")) }
    v.evaluateJavaScript("JSON.stringify(window.__busan?{t:__busan.tier.tier,l:__busan.governor.level,every:__busan.pacer.every,period:__busan.pacer.period,ms:__busan.frameMs,frames:__busan.frames,ua:navigator.userAgent}:{})") { r, _ in print(r ?? ""); NSApp.terminate(nil) }
  }
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory); let d = D(); app.delegate = d; app.run()
