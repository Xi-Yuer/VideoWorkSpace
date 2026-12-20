#!/usr/bin/env swift

// macOS 离线回归插画：swift tools/make_second_fixture_art.swift [q1 ... q5]
// 800 × 600 逻辑坐标；用系统框架绘制不含文字层的 1024 × 768 PNG。
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let width = 1024, height = 768
let ink = 0x211B1C, night = 0x222029, brown = 0x76513A, wood = 0xA16A43
let gold = 0xE5AC62, light = 0xF9DDA9, skin = 0xE7BA83, rust = 0xAA5949
let teal = 0x507D78, shade = 0x3A5356, leaf = 0x7C8565

func rgb(_ hex: Int, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: alpha)
}

struct Drawing {
    let c: CGContext

    func shape(_ path: CGPath, _ fill: Int?, _ stroke: Int?, _ w: CGFloat, _ alpha: CGFloat) {
        c.saveGState()
        c.setAlpha(alpha)
        if let fill { c.setFillColor(rgb(fill)) }
        if let stroke { c.setStrokeColor(rgb(stroke)); c.setLineWidth(w) }
        c.addPath(path)
        c.drawPath(using: fill == nil ? .stroke : (stroke == nil ? .fill : .fillStroke))
        c.restoreGState()
    }

    // 与首期同样使用简单的绝对坐标路径；不依赖字体或 SVG 渲染器。
    func p(_ commands: String, _ fill: Int? = nil, _ stroke: Int? = ink,
           _ w: CGFloat = 4, _ alpha: CGFloat = 1) {
        let tokens = commands.split(whereSeparator: \.isWhitespace)
        let path = CGMutablePath()
        var i = 0
        func point() -> CGPoint {
            let pt = CGPoint(x: Double(tokens[i])!, y: Double(tokens[i + 1])!)
            i += 2
            return pt
        }
        while i < tokens.count {
            let command = tokens[i]
            i += 1
            switch command {
            case "M": path.move(to: point())
            case "L": path.addLine(to: point())
            case "Q":
                let control = point(), end = point()
                path.addQuadCurve(to: end, control: control)
            case "C":
                let a = point(), b = point(), end = point()
                path.addCurve(to: end, control1: a, control2: b)
            case "Z": path.closeSubpath()
            default: preconditionFailure("未知矢量指令 \(command)")
            }
        }
        shape(path, fill, stroke, w, alpha)
    }

    func e(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat,
           _ fill: Int?, _ stroke: Int? = ink, _ w: CGFloat = 4, _ alpha: CGFloat = 1) {
        let rect = CGRect(x: x - rx, y: y - ry, width: 2 * rx, height: 2 * ry)
        shape(CGPath(ellipseIn: rect, transform: nil), fill, stroke, w, alpha)
    }

    func at(_ x: CGFloat, _ y: CGFloat, _ scale: CGFloat = 1, _ angle: CGFloat = 0,
            _ draw: () -> Void) {
        c.saveGState()
        c.translateBy(x: x, y: y)
        c.scaleBy(x: scale, y: abs(scale))
        c.rotate(by: angle)
        draw()
        c.restoreGState()
    }

    func eye(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat = 4) {
        e(x, y, r, r * 1.15, ink, nil)
        e(x - r * 0.25, y - r * 0.30, r * 0.25, r * 0.25, light, nil)
    }

    func wash(_ hue: Int, x: CGFloat = 400, y: CGFloat = 245) {
        c.setFillColor(rgb(night))
        c.fill(CGRect(x: 0, y: 0, width: 800, height: 600))
        let stops = [rgb(hue), rgb(night)] as CFArray
        if let glow = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                                 colors: stops, locations: [0, 1]) {
            let center = CGPoint(x: x, y: y)
            c.drawRadialGradient(glow, startCenter: center, startRadius: 16,
                                 endCenter: center, endRadius: 530,
                                 options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
    }

    func grain(_ seed: UInt64) {
        var state = seed
        func unit() -> CGFloat {
            state = state &* 2862933555777941757 &+ 3037000493
            return CGFloat(state >> 40) / CGFloat(1 << 24)
        }
        for i in 0..<6500 {
            let x = unit() * 800, y = unit() * 600, r = 0.25 + unit() * 0.85
            e(x, y, r * 1.75, r * 0.62, i.isMultiple(of: 3) ? ink : gold, nil, 1, 0.16)
        }
    }

    func hills(_ offset: CGFloat = 0) {
        at(0, offset) {
            p("M 0 270 Q 59 241 129 246 Q 198 180 260 219 Q 329 176 387 240 Q 436 246 485 218 Q 552 191 594 220 Q 661 174 724 215 L 800 238 L 800 385 L 0 385 Z", 0x645548, nil)
            p("M 0 305 Q 87 259 146 290 Q 217 238 285 272 Q 360 307 409 283 Q 495 258 553 285 Q 644 222 719 268 L 800 279 L 800 400 L 0 400 Z", 0x414446, nil)
            p("M 15 298 Q 78 271 138 293 M 207 270 Q 241 255 274 268 M 579 283 Q 657 244 713 267", nil, gold, 1.4, 0.42)
        }
    }

    func grass(_ x: CGFloat, _ y: CGFloat, _ scale: CGFloat = 1) {
        at(x, y, scale) {
            p("M -21 0 Q -23 -18 -34 -27 Q -18 -23 -11 -7 Q -15 -31 -23 -43 Q -6 -37 1 -11 Q 8 -33 25 -39 Q 14 -22 13 -7 Q 24 -19 40 -17 Q 29 -12 23 0 Z", leaf, nil)
            p("M -30 3 Q -4 -2 31 2", nil, gold, 1.6, 0.66)
        }
    }

    // 侧脸以同一比例重复使用；向左的侧脸由调用处镜像。
    func profile(_ alarmed: Bool = false, sidelong: Bool = false) {
        p("M -31 9 Q -39 -16 -22 -31 Q -4 -44 19 -28 Q 31 -20 31 -2 L 43 10 Q 45 15 33 17 Q 30 35 15 39 Q -7 45 -22 29 Z", skin)
        p("M -27 25 Q -50 12 -46 -10 Q -45 -36 -19 -43 Q 13 -53 26 -28 Q 15 -31 10 -24 Q -4 -11 -20 -10 L -22 19 Z", ink)
        p("M -36 -31 Q -55 -42 -42 -53 Q -31 -62 -22 -47 L -19 -40 Z", ink)
        p("M -40 -37 L -25 -44 M -38 -11 Q -36 -29 -19 -34", nil, gold, 2.4, 0.74)
        p("M -24 13 Q -29 2 -19 3 Q -12 5 -16 16", nil, brown, 2.5)
        if sidelong {
            p("M 10 -9 Q 18 -15 26 -11 M 22 27 Q 26 23 32 25", nil, ink, 2.8)
            e(21, 0, 7.5, 6, light, nil)
            eye(17, 0, 3.6)
        } else if alarmed {
            p("M 10 -10 Q 18 -17 26 -13", nil, ink, 3.2)
            e(21, 1, 7.5, 6, light, nil)
            eye(24, 2, 3.6)
            e(29, 26, 5.2, 6.2, ink, nil)
        } else {
            p("M 11 -7 Q 19 -12 26 -7 M 23 25 Q 27 27 32 24", nil, ink, 2.5)
            eye(23, 0, 3.8)
        }
    }

    // 刀剑沿局部坐标的 +x 方向伸出，横挡和刀尖用浅色分隔。
    func sword() {
        p("M -24 -5 L 9 -5 L 9 6 L -24 6 Q -30 0 -24 -5 Z", brown, ink, 3)
        p("M 12 -6 L 118 -6 L 145 0 L 119 7 L 12 7 Z", light, ink, 3)
        p("M 21 1 L 132 1", nil, 0x77989B, 2)
        p("M 9 -13 L 9 13", nil, gold, 5)
    }

    // q1：抱膝的农人紧挨树桩，锄已搁下，兔子从对面草间露脸。
    func rabbitStump() {
        wash(0x9E6B49, x: 474, y: 190)
        e(528, 174, 60, 60, gold, nil, 1, 0.63)
        hills(-3)
        p("M 0 362 Q 181 313 411 336 Q 594 353 800 300 L 800 600 L 0 600 Z", brown, nil)
        p("M 0 401 Q 176 350 403 371 Q 613 399 800 342", nil, gold, 3, 0.55)
        p("M 0 452 Q 145 376 292 403 Q 165 433 102 600 L 0 600 Z M 135 600 Q 212 465 326 427 Q 341 421 358 424 Q 260 489 259 600 Z M 296 600 Q 323 513 383 462 Q 397 450 414 448 Q 371 516 376 600 Z", 0x483633, nil)
        p("M 0 459 Q 140 388 268 404 M 136 596 Q 220 473 321 437 M 298 599 Q 339 513 389 467", nil, gold, 3, 0.53)
        p("M 27 495 L 58 476 M 80 466 L 116 452 M 179 536 L 208 514 M 320 560 L 333 544 M 508 478 Q 555 465 609 470 M 598 531 Q 661 506 730 510", nil, gold, 2.7, 0.36)
        grass(683, 374, 1.12)
        grass(751, 386, -0.75)
        e(593, 428, 157, 21, ink, nil, 1, 0.34)

        p("M 490 334 L 503 405 L 487 438 L 531 432 L 553 441 L 579 427 L 610 429 L 585 403 L 596 332 Z", wood)
        e(543, 332, 54, 18, gold)
        e(543, 331, 34, 10, nil, brown, 2.4, 0.8)
        e(543, 331, 16, 5, nil, brown, 2, 0.8)
        p("M 516 354 Q 524 372 520 413 M 546 352 L 554 375 L 550 415 M 577 350 L 569 388 L 576 422", nil, brown, 4)
        p("M 509 356 Q 516 370 510 384 M 535 361 L 538 389 M 583 358 L 579 369", nil, light, 2, 0.63)

        e(697, 410, 42, 10, ink, nil, 1, 0.47)
        e(728, 390, 11, 12, light, ink, 3)
        e(704, 388, 28, 19, skin, ink, 3)
        p("M 682 367 Q 672 345 681 329 Q 693 325 695 364 M 674 369 Q 659 348 663 335 Q 672 328 684 365", light, ink, 3)
        p("M 682 340 L 686 357 M 668 343 L 674 356", nil, rust, 2.6)
        p("M 691 371 Q 688 359 672 364 Q 660 369 659 381 L 650 389 Q 650 399 668 400 L 696 402 Z", light, ink, 3)
        eye(670, 381, 3.6)
        p("M 651 389 L 657 390 M 677 402 L 666 406 M 709 397 Q 702 403 714 408 L 728 408", nil, brown, 2.8)

        p("M 343 346 Q 326 369 319 402 Q 312 439 335 452 Q 391 474 455 450 L 476 417 Q 440 398 418 353 Z", teal)
        p("M 355 337 L 362 291 L 390 287 L 391 331 L 418 351 L 393 372 Z", skin)
        at(367, 277, 1.12) { profile() }
        p("M 351 331 L 375 345 L 397 327 L 412 345 L 380 366 L 344 346 Z", light)
        p("M 399 451 Q 417 428 435 396 Q 446 379 464 388 Q 481 399 469 420 L 453 438 L 482 444 Q 490 451 480 459 L 455 467 Z", 0x5D605E)
        p("M 466 442 Q 487 439 504 450 Q 515 459 500 467 Q 487 475 463 467 Z", ink)
        p("M 344 367 Q 329 386 349 407 Q 378 427 421 415 L 445 398 L 430 383 L 400 391 Q 379 386 372 374", teal)
        p("M 422 389 Q 433 376 449 375 Q 462 374 463 383 L 453 390 Q 466 389 465 397 Q 458 406 444 406 L 430 413 Z", skin)
        p("M 436 391 L 451 385 M 445 398 L 455 394 M 340 424 Q 375 449 413 436", nil, brown, 2.8)
        p("M 321 459 Q 368 476 424 465 M 258 503 Q 281 497 307 498", nil, gold, 2.5, 0.48)

        p("M 92 520 L 269 421", nil, ink, 12)
        p("M 92 518 L 269 419", nil, gold, 6.5)
        p("M 262 415 L 275 407 L 305 431 Q 309 436 303 440 L 283 452 Z", 0x92A49B)
        p("M 287 446 L 303 436", nil, light, 2.4)
        grass(73, 554, 1.34)
        grass(646, 526, 0.95)
    }

    // q2：日刚出，篱头公鸡昂首张喙，院中只有踏弓步挥剑的人。
    func dawnPractice() {
        wash(0x826856, x: 621, y: 242)
        p("M 274 283 Q 525 214 800 260", nil, gold, 53, 0.18)
        e(653, 229, 55, 55, gold, nil, 1, 0.76)
        hills(22)
        p("M 0 402 Q 246 348 475 381 Q 681 385 800 350 L 800 600 L 0 600 Z", 0x594638, nil)
        p("M 0 451 Q 255 394 500 431 Q 679 452 800 411 M 57 527 Q 134 508 188 510 M 263 552 Q 427 543 533 557", nil, gold, 3.2, 0.42)

        p("M 0 206 L 214 204 L 222 393 L 0 435 Z", brown)
        p("M 35 251 L 113 240 L 113 406 L 31 422 Z", night)
        p("M 27 253 L 83 274 L 83 409 L 30 425 Z", wood)
        p("M 46 275 L 46 410 M 70 284 L 70 405 M 134 260 L 196 252 M 147 313 L 211 303 M 129 370 L 206 359", nil, gold, 2.5, 0.6)
        p("M 0 156 Q 111 164 203 133 Q 215 167 250 198 Q 131 231 0 221 Z", shade)
        p("M 0 209 Q 122 217 238 200 M 40 170 Q 66 191 68 209 M 106 164 Q 135 183 140 207 M 162 150 Q 186 175 197 198", nil, gold, 3, 0.6)
        e(172, 271, 34, 39, gold, nil, 1, 0.18)
        p("M 172 217 L 172 251 M 160 286 L 184 286", nil, gold, 3.2)
        p("M 160 251 L 183 251 Q 199 269 183 284 L 160 284 Q 148 272 160 251 Z", gold, brown, 3)
        e(171, 267, 8, 12, light, nil)

        p("M 576 400 L 800 357 M 582 432 L 800 394", nil, ink, 17)
        p("M 576 397 L 800 354 M 582 429 L 800 391", nil, wood, 8)
        p("M 598 372 L 595 463 M 679 357 L 680 446 M 759 342 L 761 427", nil, ink, 16)
        p("M 598 369 L 595 459 M 679 353 L 680 442 M 759 338 L 761 423", nil, gold, 5)

        p("M 663 324 Q 630 334 607 310 Q 586 288 600 262 Q 604 288 624 289 Q 607 266 623 245 Q 625 270 645 277 Q 664 289 670 312 Z", teal)
        p("M 609 280 Q 619 304 640 306 M 626 266 Q 637 288 651 294", nil, gold, 2.4, 0.8)
        p("M 666 337 L 658 367 L 678 366 M 697 333 L 692 362 L 712 364 M 658 367 L 649 375 M 692 362 L 684 370", nil, brown, 4)
        p("M 635 303 Q 647 282 673 287 Q 687 284 687 256 Q 687 231 704 225 Q 724 221 737 241 Q 747 254 731 271 Q 728 314 709 330 Q 681 353 650 335 Q 633 328 635 303 Z", light)
        p("M 686 235 Q 671 223 680 216 Q 687 210 695 221 Q 695 204 705 207 Q 714 210 714 222 Q 725 206 733 220 L 731 233 Z", rust)
        p("M 735 237 L 759 230 L 749 246 L 735 250 Z M 735 250 L 751 254 L 735 261 Z", gold, ink, 2.8)
        p("M 733 258 Q 747 275 732 281 Q 721 279 725 267", rust, ink, 3)
        p("M 649 305 Q 671 301 700 290 Q 697 320 677 325 Q 658 325 649 305 Z", gold, brown, 3)
        p("M 656 310 Q 673 309 688 301 M 673 318 L 685 309", nil, brown, 2.5)
        eye(724, 241, 4.8)

        e(381, 512, 214, 21, ink, nil, 1, 0.42)
        p("M 348 391 Q 285 430 243 460 L 207 475 L 216 490 Q 289 480 373 431 M 378 427 L 452 435 L 478 491 L 501 483 L 479 414 Q 470 390 433 392 L 406 386 Z", shade)
        p("M 213 471 L 177 490 Q 165 502 186 504 L 226 494 L 231 481 Z M 477 480 L 477 501 L 528 501 Q 544 497 528 488 L 498 481 Z", ink)
        p("M 353 343 Q 323 362 316 386 L 292 421 Q 339 456 398 437 Q 416 424 457 404 L 424 371 L 432 332 L 398 310 Z", rust)
        p("M 309 419 Q 359 433 398 421 M 323 380 Q 355 404 424 378", nil, gold, 4)
        p("M 350 372 Q 317 359 293 329 L 247 326 L 245 306 Q 299 295 318 309 L 365 329", rust)
        p("M 245 306 Q 234 293 222 299 Q 216 302 226 309 L 204 312 Q 195 318 207 323 L 248 325 Z", skin)
        p("M 386 291 L 378 318 L 400 336 L 422 319 L 419 279 Z", skin)
        at(406, 270, 1.04, -0.14) { profile() }
        p("M 382 310 L 399 325 L 421 309 L 434 324 L 404 347 L 372 326 Z", light)
        p("M 405 349 Q 434 347 456 324 L 478 280 L 505 289 Q 476 363 438 376 Q 413 383 397 373", rust)
        p("M 476 286 L 484 269 L 509 281 L 503 296 Z", light)
        at(518, 252, 1.02, -0.74) { sword() }
        p("M 486 269 Q 492 254 508 246 Q 522 240 527 248 Q 530 255 520 259 Q 530 260 523 267 Q 512 277 502 279 Z", skin, ink, 3)
        p("M 507 256 L 513 252 M 538 198 Q 553 182 573 174 M 564 218 Q 588 203 611 201", nil, light, 2.4, 0.64)
        grass(647, 471, 0.8)
        grass(107, 482, -0.9)
    }

    // q3：船向右，尾流向左；船内是刻记号的小刀，左下是已经落水的长剑。
    func markBoat() {
        wash(0x8B6B50, x: 376, y: 170)
        e(311, 171, 51, 51, gold, nil, 1, 0.72)
        hills(-38)
        p("M 0 292 Q 177 274 354 294 Q 594 263 800 283 L 800 600 L 0 600 Z", 0x3D5356, nil)
        p("M 0 326 Q 223 301 392 327 Q 605 302 800 305 M 30 359 Q 94 350 162 357 M 611 343 Q 692 325 764 330 M 514 536 Q 638 516 759 522 M 489 562 Q 538 555 579 555", nil, gold, 2.8, 0.56)
        p("M 0 565 Q 132 508 249 534 Q 395 559 526 500 Q 677 470 800 480 L 800 600 L 0 600 Z", 0x304649, nil)
        p("M 267 432 C 222 411 175 407 105 424 M 280 450 C 208 439 163 461 75 447 M 321 473 C 257 475 211 465 137 487", nil, light, 4, 0.65)

        // 数道水纹横过剑身，表明长剑位于水中。
        at(135, 438, 1.10, 0.94) { sword() }
        p("M 79 469 Q 113 458 151 465 M 117 487 Q 161 476 197 481 M 156 506 Q 183 498 219 505 M 184 526 Q 206 520 229 525 M 204 547 L 250 545", nil, 0x7EA4A1, 4.2, 0.91)

        e(515, 437, 239, 42, ink, nil, 1, 0.30)
        p("M 260 366 Q 469 323 724 352 L 688 421 L 313 460 Z", brown)
        p("M 276 366 Q 497 340 695 355 Q 527 388 316 392 Z", 0xC28D57)
        p("M 309 374 Q 448 358 582 357 M 334 386 L 624 362", nil, light, 2.5, 0.65)
        p("M 385 371 Q 394 328 426 305 L 472 317 Q 477 351 461 380 Z", shade)
        p("M 408 235 Q 365 245 351 283 Q 335 324 372 357 Q 410 358 449 336 L 471 297 L 458 247 Z", teal)
        p("M 369 271 Q 378 301 414 313 L 443 301 M 355 312 Q 373 337 405 340", nil, gold, 3.5, 0.69)
        p("M 442 252 L 462 231 L 489 246 L 473 276 L 456 287 Z", skin)
        at(485, 232, 0.99, 0.59) { profile() }
        p("M 448 243 Q 462 259 483 263 L 477 281 Q 458 277 439 259 Z", light)

        p("M 254 363 Q 422 414 725 347 Q 709 397 660 436 Q 482 492 321 459 Q 275 437 254 363 Z", wood)
        p("M 294 423 Q 472 471 685 407 Q 672 423 659 434 Q 482 486 322 457 Z", brown, nil)
        p("M 262 371 Q 447 422 714 357 M 318 441 Q 441 469 555 448 M 572 444 Q 626 435 656 424", nil, light, 4, 0.75)
        p("M 330 422 Q 385 436 412 433 M 596 415 Q 639 406 663 394", nil, brown, 3.2)
        p("M 532 395 L 518 399 L 523 390", ink, ink, 3.5)
        p("M 522 399 L 530 397 M 509 403 L 506 407", nil, light, 2.3)

        p("M 460 289 Q 488 291 505 320 L 528 349 L 504 365 Q 484 346 472 328 Q 451 337 431 326", teal)
        p("M 500 350 L 520 339 L 535 354 L 514 369 Z", light)
        p("M 519 363 L 528 393 Q 533 399 535 391 L 537 361 Z", light, ink, 3.1)
        p("M 517 355 Q 521 343 532 345 Q 547 347 548 357 Q 551 366 542 371 Q 535 376 528 369 L 521 373 Z", skin, ink, 3.2)
        p("M 528 355 L 540 358 M 528 362 L 540 365", nil, brown, 2.5)
        p("M 670 448 Q 734 423 751 399 M 679 466 Q 730 453 767 418 M 283 476 Q 356 499 435 494", nil, light, 3.1, 0.58)
    }

    // q4：墙弓与杯中倒影同向弯曲；影子没有头、眼或实体轮廓。
    func bowInCup() {
        wash(0x966747, x: 510, y: 220)
        p("M 179 158 L 358 0 L 649 0 L 364 372 L 111 407 Z", gold, nil, 1, 0.14)
        p("M 41 0 L 57 0 L 57 404 L 41 412 Z M 753 0 L 766 0 L 766 448 L 753 445 Z", brown, nil)
        p("M 0 353 L 800 393 M 0 366 L 800 408", nil, gold, 3.2, 0.38)
        p("M 66 40 L 177 40 L 177 244 L 66 256 Z", shade, brown, 5)
        p("M 75 54 L 165 51 L 165 232 L 75 244 Z", 0xC09261, nil)
        p("M 109 52 L 109 241 M 140 52 L 140 234 M 72 105 L 170 100 M 72 169 L 170 164", nil, brown, 5.3)

        p("M 592 113 Q 610 85 622 106 L 613 125", nil, ink, 5)
        p("M 515 119 Q 534 152 571 144 Q 617 104 661 130 Q 706 161 681 213 Q 667 242 673 272 Q 675 289 686 300", nil, ink, 15, 0.48)
        p("M 509 113 Q 531 145 571 136 Q 613 100 650 126 Q 698 151 674 203 Q 655 237 663 265 Q 667 285 680 295", nil, ink, 13)
        p("M 509 113 Q 531 145 571 136 Q 613 100 650 126 Q 698 151 674 203 Q 655 237 663 265 Q 667 285 680 295", nil, gold, 7.6)
        p("M 511 115 L 678 293", nil, light, 2.5)
        p("M 660 135 Q 677 153 677 176", nil, light, 3.2, 0.77)
        p("M 669 177 L 681 181 M 667 185 L 679 189 M 666 193 L 677 197", nil, rust, 3)

        p("M 66 412 Q 55 485 25 562 L 242 578 L 345 479 L 277 355 L 177 331 Z", shade)
        p("M 86 447 Q 128 469 163 461 M 68 503 Q 151 529 219 503", nil, teal, 6)
        p("M 171 324 L 193 286 L 225 305 L 230 351 L 206 364 Z", skin)
        at(213, 271, 1.48, 0.31) { profile(true) }
        p("M 171 310 L 212 342 L 232 321 L 253 337 L 216 367 L 164 331 Z", light)

        p("M 222 380 Q 251 389 273 353 L 298 292 L 326 307 Q 304 382 278 411 Q 250 442 224 422", teal)
        p("M 291 317 L 299 294 L 327 307 L 319 331 Z", light)
        p("M 301 294 Q 292 276 298 261 Q 301 251 306 255 L 309 273 L 313 244 Q 318 235 323 244 L 321 269 L 329 249 Q 336 241 340 251 L 333 274 L 344 262 Q 352 256 354 266 L 346 285 Q 338 300 325 309 Z", skin, ink, 3.4)
        p("M 313 280 Q 324 274 332 281", nil, brown, 2.7)

        p("M 172 492 L 411 413 Q 606 394 800 431 L 800 600 L 193 600 Z", wood)
        p("M 175 491 Q 441 469 800 495 L 800 600 L 194 600 Z", brown)
        p("M 185 492 Q 414 467 798 493 M 311 529 Q 520 509 788 534 M 642 569 Q 712 567 785 574", nil, gold, 3.2, 0.62)
        p("M 103 400 Q 128 380 155 408 L 225 441 L 376 412 L 383 439 Q 280 492 222 490 Q 137 487 103 446", teal)
        p("M 370 415 L 389 408 L 400 434 L 384 443 Z", light)
        p("M 390 407 Q 410 399 421 403 L 451 410 Q 461 415 451 419 L 424 420 L 436 429 Q 444 436 435 439 Q 427 443 409 435 L 392 435 Z", skin, ink, 3.4)
        p("M 408 418 L 423 420", nil, brown, 2.8)

        // 夸张近景杯口，杯内弧线只出现在液面。
        e(601, 529, 125, 23, ink, nil, 1, 0.42)
        p("M 494 453 Q 504 504 533 526 Q 589 554 644 524 Q 678 490 688 453 Z", 0xBD8B58)
        p("M 518 493 Q 567 521 627 505 M 528 507 Q 561 529 611 521 M 654 497 Q 669 478 674 466", nil, light, 3.7, 0.72)
        e(591, 450, 98, 42, light, ink, 4)
        e(591, 451, 83, 30, 0xAEC4AC, brown, 2.5)
        p("M 542 438 Q 560 448 580 445 Q 615 430 638 443 Q 657 451 638 460 Q 628 465 639 473", nil, 0x3B4D4C, 6.3, 0.85)
        p("M 540 430 Q 558 424 576 425 M 513 456 Q 531 468 553 470 M 641 435 L 651 439", nil, light, 2.8, 0.88)
    }

    func musician(_ robe: Int, _ playing: Bool) {
        e(29, 178, 78, 17, ink, nil, 1, 0.47)
        p("M -21 47 Q -61 77 -53 132 Q -49 158 -67 175 Q -3 198 61 179 Q 88 168 75 147 L 53 89 L 41 51 Z", robe)
        p("M -50 157 Q 0 176 59 164 M -44 130 Q -10 145 6 143", nil, gold, 2.8, 0.73)
        p("M -20 20 L -22 52 L 13 68 L 31 44 L 23 23 Z", skin)
        profile(sidelong: !playing)
        p("M -24 43 L -1 54 L 27 42 L 37 53 L 1 74 L -34 55 Z", light)

        // 同一竽造型；假吹奏者把整件乐器向身体外侧放低，吹嘴离唇。
        at(playing ? 0 : 17, playing ? 0 : 30) {
            p("M 34 24 Q 71 26 75 84", nil, ink, 11)
            p("M 34 24 Q 71 26 75 84", nil, gold, 5.5)
            let pipes = [(70, -34), (81, -59), (92, -69), (103, -50), (114, -26)]
            for (x, y) in pipes {
                p("M \(x) \(y) L \(x) 99", nil, ink, 12)
                p("M \(x) \(y) L \(x) 97", nil, gold, 7)
                p("M \(x - 3) \(y) L \(x + 2) \(y)", nil, light, 2.8)
                p("M \(x - 4) 1 L \(x + 4) 1 M \(x - 4) 31 L \(x + 4) 31", nil, brown, 2.2)
            }
            p("M 62 80 Q 98 72 123 82 L 120 102 Q 94 118 67 103 Z", wood, ink, 3.3)
            p("M 68 85 Q 97 81 118 86 M 74 105 Q 98 108 116 100", nil, light, 2.4, 0.82)
            if playing {
                p("M 6 76 Q 44 66 63 42 L 78 54 Q 65 84 39 100 Q 20 112 4 100", robe)
                p("M 63 41 Q 72 28 88 24 Q 97 23 97 29 L 86 34 L 100 34 Q 108 39 100 43 L 88 45 L 97 47 Q 101 54 93 55 L 78 57 L 71 64 Z", skin, ink, 3)
                p("M -31 103 Q 11 124 54 91 L 68 104 Q 50 131 15 139 Q -15 146 -39 131", robe)
                p("M 55 92 Q 66 82 79 80 Q 91 80 90 86 L 79 91 L 91 93 Q 97 97 89 101 L 68 108 Z", skin, ink, 3)
            } else {
                p("M -46 101 Q -3 103 41 92 L 54 110 Q 5 139 -31 133", robe)
                p("M 42 95 Q 55 87 69 92 Q 79 96 76 101 L 67 103 Q 78 106 67 112 Q 58 116 52 114 L 45 116 Z", skin, ink, 3)
                p("M -17 118 Q 19 132 49 116 L 61 131 Q 30 157 -7 148", robe)
                p("M 48 116 Q 58 109 72 104 Q 83 105 81 111 L 74 117 L 88 115 Q 97 118 89 125 Q 74 131 60 134 Z", skin, ink, 3)
            }
        }
    }

    // q5：合奏中其余吹嘴贴唇，只有第三人把竽放低，手不按孔并偷瞟同伴。
    func fakeMusician() {
        wash(0x856448, x: 410, y: 222)
        p("M 0 428 Q 399 385 800 429 L 800 600 L 0 600 Z", 0x5C473B, nil)
        for x in [35, 217, 412, 602, 765] {
            p("M \(x - 10) 97 L \(x + 17) 97 L \(x + 17) 420 L \(x - 10) 420 Z", 0x60443A, nil)
            p("M \(x - 5) 111 L \(x - 5) 415 M \(x - 20) 418 L \(x + 25) 418", nil, gold, 2.5, 0.59)
        }
        p("M 0 69 Q 396 43 800 69 L 800 108 Q 401 87 0 110 Z", brown, nil)
        p("M 0 94 Q 398 69 800 92 M 0 432 Q 396 402 800 435", nil, gold, 3.6, 0.68)
        p("M 82 470 Q 401 445 732 468 L 795 550 Q 421 580 26 548 Z", 0x794D42, nil)
        p("M 91 484 Q 405 455 721 480 L 770 539 Q 422 564 55 538 Z", nil, gold, 2.5, 0.54)

        at(100, 292, 0.91) { musician(shade, true) }
        at(276, 291, 0.95) { musician(teal, true) }
        at(454, 303, 1.00) { musician(rust, false) }
        at(640, 288, 0.93) { musician(teal, true) }
    }
}

enum RenderError: Error { case context, image, encoder, output }

func render(_ scene: (Drawing) -> Void, seed: UInt64) throws -> Data {
    guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                  bytesPerRow: width * 4, space: colorSpace,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
        throw RenderError.context
    }
    context.translateBy(x: 0, y: CGFloat(height))
    context.scaleBy(x: CGFloat(width) / 800, y: -CGFloat(height) / 600)
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.setShouldAntialias(true)
    let drawing = Drawing(c: context)
    scene(drawing)
    drawing.grain(seed)
    guard let image = context.makeImage() else { throw RenderError.image }
    let buffer = NSMutableData()
    guard let encoder = CGImageDestinationCreateWithData(buffer, UTType.png.identifier as CFString, 1, nil)
    else { throw RenderError.encoder }
    CGImageDestinationAddImage(encoder, image, nil)
    guard CGImageDestinationFinalize(encoder) else { throw RenderError.output }
    return buffer as Data
}

let scenes: [(String, (Drawing) -> Void)] = [
    ("q1", { $0.rabbitStump() }),
    ("q2", { $0.dawnPractice() }),
    ("q3", { $0.markBoat() }),
    ("q4", { $0.bowInCup() }),
    ("q5", { $0.fakeMusician() }),
]
let requested = Set(CommandLine.arguments.dropFirst())
let supported = Set(scenes.map(\.0))
guard requested.isSubset(of: supported) else {
    FileHandle.standardError.write(Data("用法：swift tools/make_second_fixture_art.swift [q1 ... q5]\n".utf8))
    exit(EXIT_FAILURE)
}
let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let folder = root.appendingPathComponent("public/fixtures/idiom-002", isDirectory: true)

do {
    let images = try scenes.enumerated().compactMap { index, scene -> (String, Data)? in
        guard requested.isEmpty || requested.contains(scene.0) else { return nil }
        return (scene.0, try render(scene.1, seed: 31749 + UInt64(index)))
    }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    for (id, image) in images {
        let filename = "\(id).png"
        try image.write(to: folder.appendingPathComponent(filename), options: .atomic)
        print("public/fixtures/idiom-002/\(filename)  \(width) × \(height)")
    }
} catch {
    FileHandle.standardError.write(Data("生成离线题图失败：\(error)\n".utf8))
    exit(EXIT_FAILURE)
}
