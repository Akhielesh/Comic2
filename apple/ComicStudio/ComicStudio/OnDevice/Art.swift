import SwiftUI
import UIKit

enum StudioTheme {
    static let paper = Color(red: 0.98, green: 0.96, blue: 0.90)
    static let ink = Color(red: 0.09, green: 0.11, blue: 0.12)
    static let accent = Color(red: 0.73, green: 0.20, blue: 0.10)
}

private struct PrintColors {
    let ink = StudioTheme.ink
    let paper = StudioTheme.paper
    let spot: Color
    let tint: Color

    init(_ palette: Int) {
        switch palette {
        case 1:
            spot = Color(red: 0.21, green: 0.46, blue: 0.58)
            tint = Color(red: 0.65, green: 0.80, blue: 0.80)
        case 2:
            spot = Color(red: 0.81, green: 0.56, blue: 0.19)
            tint = Color(red: 0.91, green: 0.79, blue: 0.54)
        default:
            spot = Color(red: 0.90, green: 0.31, blue: 0.18)
            tint = Color(red: 0.94, green: 0.72, blue: 0.56)
        }
    }
}

struct PanelArt: View {
    let artwork: Int
    let palette: Int

    private var description: String {
        switch artwork {
        case 1: return "A small spacecraft crosses the orbit of a cratered moon."
        case 2: return "A winding road cuts between desert mesas."
        case 3: return "A sailboat rides beneath the curling crest of a wave."
        default: return "A train crosses the rooftops beneath a full moon."
        }
    }

    var body: some View {
        Canvas { context, size in
            // Crop like a printed cover, preserving circles and line widths at every size.
            let scale = max(size.width / 320, size.height / 200)
            context.translateBy(x: (size.width - 320 * scale) / 2,
                                y: (size.height - 200 * scale) / 2)
            context.scaleBy(x: scale, y: scale)
            let print = ScenePrint(context: context, colors: PrintColors(palette))
            switch artwork {
            case 1: print.orbit()
            case 2: print.desert()
            case 3: print.ocean()
            default: print.city()
            }
        }
        .clipped()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(description))
    }
}

private struct ScenePrint {
    let context: GraphicsContext
    let colors: PrintColors

    func rect(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: Color) {
        context.fill(Path(CGRect(x: x, y: y, width: w, height: h)), with: .color(color))
    }

    func ellipse(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: Color) {
        context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: w, height: h)), with: .color(color))
    }

    func shape(_ points: [(CGFloat, CGFloat)], _ color: Color) {
        guard let first = points.first else { return }
        var path = Path()
        path.move(to: CGPoint(x: first.0, y: first.1))
        for (x, y) in points.dropFirst() {
            path.addLine(to: CGPoint(x: x, y: y))
        }
        path.closeSubpath()
        context.fill(path, with: .color(color))
    }

    func stroke(_ x: CGFloat, _ y: CGFloat, _ u: CGFloat, _ v: CGFloat, _ color: Color, _ width: CGFloat = 1) {
        var path = Path()
        path.move(to: CGPoint(x: x, y: y))
        path.addLine(to: CGPoint(x: u, y: v))
        context.stroke(path, with: .color(color), lineWidth: width)
    }

    func city() {
        let c = colors
        rect(0, 0, 320, 200, c.spot)
        ellipse(112, 8, 89, 89, c.paper)
        // Speed lines in the sky and three silhouettes establish depth behind the train.
        for index in 0..<11 {
            let x = CGFloat(index * 31)
            stroke(x, 10 + CGFloat(index % 3 * 10), x + 21, 7 + CGFloat(index % 3 * 10), c.ink.opacity(0.55))
        }
        let heights: [CGFloat] = [39, 49, 32, 70, 55, 80, 45, 51, 76, 67, 48, 61, 42, 87, 63, 52]
        for (index, height) in heights.enumerated() {
            let x = CGFloat(index * 21)
            rect(x, 151 - height, 19, height, c.tint)
            rect(x + 4, 144 - height, 9, 8, c.tint)
        }
        shape([(0,80),(24,80),(24,65),(49,65),(49,110),(68,110),(68,87),
               (96,87),(96,114),(114,114),(114,54),(123,54),(123,43),(130,35),
               (138,43),(138,54),(148,54),(148,104),(171,104),(171,77),(194,77),
               (194,105),(214,105),(214,58),(240,58),(240,92),(263,92),(263,73),
               (292,73),(292,111),(320,111),(320,200),(0,200)], c.ink)
        stroke(130, 35, 130, 16, c.ink, 1.6)
        let facades: [(CGFloat, CGFloat, Int)] = [(28,72,3),(75,94,3),(119,62,4),(177,84,2),(218,65,3),(269,80,3)]
        for (x, y, columns) in facades {
            for col in 0..<columns {
                for row in 0..<7 where (col + row) % 4 != 2 {
                    rect(x + CGFloat(col * 6), y + CGFloat(row * 8), 2, 4, c.tint)
                }
            }
        }
        // A narrow stripe of lit windows runs through the elevated train.
        shape([(18,160),(27,151),(225,118),(242,119),(249,125),(18,165)], c.paper)
        for index in 0..<26 {
            let x = CGFloat(32 + index * 8)
            let y = 152 - (x - 32) / 6.2
            shape([(x,y),(x+5,y-1),(x+5,y+2),(x,y+3)], c.ink)
        }
        shape([(0,169),(320,114),(320,121),(0,180)], c.spot)
        stroke(0,183,320,124,c.paper,1.6)
        for index in 0..<8 {
            let x = CGFloat(index * 49)
            let y = 184 - x * 0.185
            stroke(x,y,x+22,203,c.tint,1.6)
            stroke(x+22,203,x+41,y-7,c.tint,1.6)
        }
    }

    func orbit() {
        let c = colors
        rect(0, 0, 320, 200, c.ink)
        for index in 0..<74 {
            let x = CGFloat((index * 139 + 19) % 320)
            let y = CGFloat((index * 73 + 13) % 200)
            let d: CGFloat = index % 5 == 0 ? 2.3 : 1
            ellipse(x,y,d,d,c.paper)
        }
        // Cast shadow and offset crater rims use a second printing plate.
        ellipse(101, 21, 137, 137, c.spot)
        ellipse(95, 18, 134, 134, c.tint)
        var lit = context
        lit.clip(to: Path(ellipseIn: CGRect(x: 95, y: 18, width: 134, height: 134)))
        lit.fill(Path(ellipseIn: CGRect(x: 47, y: -10, width: 163, height: 161)), with: .color(c.paper))
        let craters: [(CGFloat, CGFloat, CGFloat)] = [(125,50,18),(173,65,9),(107,78,12),(150,94,30),(183,113,11),(142,36,6)]
        for (x,y,d) in craters {
            ellipse(x,y,d,d*0.66,c.spot)
            ellipse(x+2,y+2,d*0.72,d*0.45,c.tint)
        }
        for i in 0..<13 {
            let x = CGFloat(160+i*6)
            var hatch = Path()
            hatch.move(to: CGPoint(x: x, y: 146))
            hatch.addLine(to: CGPoint(x: x+35, y: 105))
            lit.stroke(hatch, with: .color(c.ink.opacity(0.55)), lineWidth: 0.9)
        }
        var trail = Path()
        trail.move(to: CGPoint(x: 133, y: 42))
        trail.addQuadCurve(to: CGPoint(x: 57, y: 149), control: CGPoint(x: 22, y: 131))
        trail.addQuadCurve(to: CGPoint(x: 210, y: 99), control: CGPoint(x: 85, y: 170))
        context.stroke(trail, with: .color(c.ink), lineWidth: 3)
        context.stroke(trail, with: .color(c.spot), lineWidth: 1.5)
        shape([(191,108),(200,95),(200,87),(210,90),(233,78),(221,96),(214,99),(213,108),(209,101)], c.ink)
        shape([(199,103),(205,94),(227,82),(215,96)], c.paper)
        shape([(202,100),(192,111),(207,102)], c.spot)
        // The edge of a second body gives the small craft a distant foreground.
        ellipse(-34,173,260,116,c.spot)
        ellipse(-39,179,263,124,c.tint)
        for i in 0..<12 {
            let x = CGFloat(i*9)
            stroke(x,197,x+16,188,c.spot,1.3)
        }
    }

    func desert() {
        let c = colors
        rect(0,0,320,200,c.tint)
        ellipse(109,13,79,79,c.paper)
        shape([(0,108),(25,96),(34,80),(56,80),(61,72),(83,72),(93,90),
               (106,92),(120,106),(162,106),(174,94),(193,94),(199,81),
               (228,81),(234,94),(252,99),(263,110),(320,104),(320,200),(0,200)],c.spot)
        shape([(0,56),(38,56),(41,82),(56,85),(67,106),(87,115),(102,129),
               (0,159)],c.ink)
        shape([(0,57),(31,57),(28,76),(11,82),(7,95),(0,97)],c.paper)
        shape([(178,127),(206,116),(217,105),(228,102),(231,73),(239,73),(244,58),
               (282,58),(287,82),(293,83),(300,103),(320,109),(320,150)],c.ink)
        shape([(244,58),(277,58),(270,64),(249,65),(246,86),(240,92)],c.paper)
        for i in 0..<8 {
            let x = CGFloat(246 + i*4)
            stroke(x,76,x-5,99+CGFloat(i%3)*3,c.spot)
        }
        shape([(0,137),(81,124),(128,117),(163,118),(192,124),(265,119),
               (320,122),(320,200),(0,200)],c.spot)
        var road = Path()
        road.move(to: CGPoint(x: 158,y:118))
        road.addQuadCurve(to: CGPoint(x: 181,y:131), control: CGPoint(x:221,y:122))
        road.addQuadCurve(to: CGPoint(x: 130,y:200), control: CGPoint(x:67,y:149))
        road.addLine(to: CGPoint(x: 216,y:200))
        road.addQuadCurve(to: CGPoint(x: 180,y:155),control: CGPoint(x:139,y:162))
        road.addQuadCurve(to: CGPoint(x: 206,y:128),control: CGPoint(x:248,y:135))
        road.addQuadCurve(to: CGPoint(x: 158,y:118),control: CGPoint(x:202,y:121))
        context.fill(road, with: .color(c.paper))
        shape([(0,166),(43,157),(63,159),(48,165),(80,164),(93,167),(0,192)],c.ink)
        for i in 0..<21 {
            let x = CGFloat((i*73)%320), y = CGFloat(146+(i*19)%51)
            stroke(x,y,x+CGFloat(i%3+2)*3,y-1.6,c.ink)
        }
        // Telegraph poles recede toward the bend.
        for (x,y,h) in [(83.0,181.0,43.0),(105,160,26),(132,145,14),(156,137,8)] as [(CGFloat,CGFloat,CGFloat)] {
            stroke(x,y,x+1,y-h,c.ink,max(1,h/13))
            stroke(x-h/8,y-h+2,x+h/7,y-h+1,c.ink,max(1,h/16))
        }
    }

    func ocean() {
        let c = colors
        rect(0,0,320,200,c.tint)
        ellipse(190,18,60,60,c.paper)
        for i in 0..<6 {
            let x = CGFloat(i*56)
            stroke(x,84,x+38,84,c.spot)
            stroke(x+17,88,x+29,88,c.spot)
        }
        var wave = Path()
        wave.move(to: CGPoint(x: 0,y:81))
        wave.addCurve(to: CGPoint(x: 167,y:38),control1: CGPoint(x:63,y:110),control2: CGPoint(x:71,y:10))
        wave.addQuadCurve(to: CGPoint(x: 191,y:73),control: CGPoint(x:192,y:44))
        wave.addQuadCurve(to: CGPoint(x: 168,y:61),control: CGPoint(x:177,y:56))
        wave.addCurve(to: CGPoint(x: 186,y:125),control1: CGPoint(x:128,y:57),control2: CGPoint(x:136,y:110))
        wave.addQuadCurve(to: CGPoint(x: 320,y:100),control: CGPoint(x:253,y:146))
        wave.addLine(to: CGPoint(x: 320,y:200))
        wave.addLine(to: CGPoint(x: 0,y:200))
        wave.closeSubpath()
        context.fill(wave,with:.color(c.ink))
        var cropped = context
        cropped.clip(to:wave)
        for i in 0..<10 {
            let t = CGFloat(i)
            var sweep = Path()
            sweep.move(to: CGPoint(x:-6,y:101+t*9))
            sweep.addCurve(to: CGPoint(x:153-t*2,y:41+t*2),control1: CGPoint(x:57,y:119+t*8),
                           control2: CGPoint(x:77-t,y:40+t*3))
            cropped.stroke(sweep,with:.color(i%3 == 0 ? c.paper : c.spot),lineWidth: i%3 == 0 ? 2.3 : 1.3)
        }
        for i in 0..<7 {
            let t = CGFloat(i)
            var swell = Path()
            swell.move(to: CGPoint(x:87-t*5,y:132+t*6))
            swell.addQuadCurve(to: CGPoint(x:321,y:121+t*9),control: CGPoint(x:205,y:184+t*7))
            cropped.stroke(swell, with:.color(i%3 == 0 ? c.paper : c.tint),lineWidth:1.7)
        }
        shape([(113,45),(128,31),(138,34),(146,26),(155,33),(165,31),(173,40),(182,39),
               (179,46),(188,51),(186,56),(174,50),(168,53),(163,45),(154,48),(152,41),
               (145,44),(142,39),(131,44),(133,39)],c.paper)
        for i in 0..<14 {
            let x = CGFloat(133+(i*13)%62), y = CGFloat(14+(i*7)%23)
            ellipse(x,y,2+CGFloat(i%3),2+CGFloat(i%3),c.paper)
        }
        stroke(219,91,219,124,c.ink,1.7)
        shape([(217,92),(215,117),(198,117)],c.paper)
        shape([(222,99),(234,115),(222,115)],c.spot)
        shape([(194,119),(240,116),(230,125),(204,127)],c.ink)
        stroke(201,121,231,119,c.paper,1)
    }
}

struct PanelView: View {
    let panel: ComicPanel
    let palette: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.clear
                .aspectRatio(1.85, contentMode: .fit)
                .overlay {
                    if let data = panel.imageData, let image = UIImage(data: data) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .accessibilityLabel("Panel artwork")
                    } else {
                        PanelArt(artwork: panel.artwork, palette: palette)
                    }
                }
                .clipped()
            if !panel.caption.isEmpty {
                Text(panel.caption)
                    .font(.system(.body, design: .serif))
                    .foregroundStyle(StudioTheme.ink)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .background(StudioTheme.paper)
        .border(StudioTheme.ink, width: 2)
        .accessibilityElement(children: .combine)
    }
}

struct ComicPageView: View {
    let page: ComicPage
    let palette: Int

    var body: some View {
        VStack(spacing: 8) {
            ForEach(page.panels) { panel in
                PanelView(panel: panel, palette: palette)
            }
        }
        .padding(8)
        .background(StudioTheme.paper)
    }
}
