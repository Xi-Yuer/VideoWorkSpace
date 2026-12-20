#!/usr/bin/env swift

// 本机离线回归素材：swift tools/make_fixture_art.swift
// 800×600 矢量画布，输出 1536×1152 PNG。仅使用 macOS 系统框架。
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let ink = 0x403A31, soft = 0x827464, paper = 0xF9F1DF, cream = 0xFFF7E5
let wheat = 0xD5A76B, sand = 0xEAD3AB, umber = 0x9E6046, red = 0xA94F40
let sage = 0xA7AE86, moss = 0x6C7E60, jade = 0x64847A, sky = 0xCEDDCB
let width = 1536, height = 1152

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

    // 小型绝对坐标路径记法；不需要 SVG 解析器、浏览器或字体。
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

    func eye(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat = 4) {
        e(x, y, r, r * 1.15, ink, nil)
        e(x - r * 0.26, y - r * 0.35, r * 0.24, r * 0.24, cream, nil)
    }

    func wash(_ hue: Int) {
        c.setFillColor(rgb(paper))
        c.fill(CGRect(x: 0, y: 0, width: 800, height: 600))
        // 固定随机种子，只用于无字纸纹。
        var seed: UInt64 = 31749
        func unit() -> CGFloat {
            seed = 2862933555777941757 &* seed &+ 3037000493
            return CGFloat(seed >> 40) / CGFloat(1 << 24)
        }
        for _ in 0..<5600 {
            let x = unit() * 800, y = unit() * 600
            let r = 0.22 + unit() * 0.7
            e(x, y, r * 1.8, r * 0.65, 0x876C4E, nil, 1, 0.09)
        }
        p("M 104 351 C 94 259 146 142 267 123 C 343 109 390 127 439 106 C 514 76 648 117 685 187 C 735 281 690 386 608 425 C 496 477 384 443 268 450 C 192 452 119 422 104 351 Z", hue, nil, 1, 0.21)
        p("M 94 431 C 147 405 177 416 216 395 Q 246 380 280 379 M 594 367 C 635 351 674 359 708 336", nil, soft, 2, 0.21)
    }

    func ground(_ hue: Int = wheat) {
        e(407, 487, 300, 30, hue, nil, 1, 0.19)
        p("M 110 495 Q 150 491 191 497 M 209 511 Q 268 504 324 510 M 477 511 Q 543 509 588 510 M 608 498 Q 663 493 698 498", nil, soft, 2.4, 0.48)
    }

    func sprig(_ x: CGFloat, _ y: CGFloat, _ scale: CGFloat = 1) {
        c.saveGState()
        c.translateBy(x: x, y: y)
        c.scaleBy(x: scale, y: abs(scale))
        p("M 0 0 Q -1 -26 -12 -40 Q 4 -37 6 -13 Q 11 -28 25 -31 Q 15 -17 13 -4", sage, moss, 2.8)
        p("M -12 1 Q -5 0 9 2 M 18 2 L 28 1", nil, moss, 2.4)
        c.restoreGState()
    }

    func cloud(_ x: CGFloat, _ y: CGFloat, _ scale: CGFloat = 1) {
        c.saveGState()
        c.translateBy(x: x, y: y)
        c.scaleBy(x: scale, y: scale)
        p("M 0 21 Q 9 8 24 11 Q 35 -7 54 4 Q 69 3 77 17 Q 95 18 99 23 L 5 23", cream, nil, 2, 0.9)
        p("M 10 29 Q 40 27 72 29", nil, soft, 2, 0.35)
        c.restoreGState()
    }

    func feather(_ x: CGFloat, _ y: CGFloat, _ angle: CGFloat) {
        c.saveGState()
        c.translateBy(x: x, y: y)
        c.rotate(by: angle)
        p("M 0 12 C -14 -2 -5 -18 13 -22 Q 21 -3 0 12 Z", cream, soft, 2.6)
        p("M -6 22 Q 0 7 11 -14", nil, soft, 2)
        c.restoreGState()
    }

    // q1 鸡飞狗跳：一左一右的腾空剪影，下面留出可见的空隙与落影。
    func chickenDog() {
        wash(sand)
        cloud(401, 116, 0.75)
        ground()
        sprig(146, 476, 0.9)
        sprig(668, 477, -1.02)
        e(277, 450, 88, 10, umber, nil, 1, 0.15)
        e(522, 471, 130, 12, umber, nil, 1, 0.15)

        p("M 267 294 C 215 301 161 286 134 240 Q 161 261 181 256 C 149 224 142 186 150 153 C 163 194 193 204 205 214 C 192 188 197 164 203 147 Q 219 184 249 208 Q 280 228 284 254 Z", jade)
        p("M 156 185 Q 181 225 217 239 M 155 246 Q 185 276 237 278 M 210 172 Q 222 208 253 226", nil, moss, 3.5)
        p("M 266 307 Q 245 335 221 343 L 196 336 M 221 343 L 205 350 M 219 343 L 207 359 M 297 308 Q 276 350 257 361 L 237 357 M 257 361 L 243 374 M 257 361 L 252 378", nil, umber, 4)
        p("M 212 259 C 222 231 255 220 290 225 Q 308 219 313 190 C 317 164 344 150 363 166 Q 381 179 370 204 Q 362 222 353 243 C 345 289 314 319 267 316 C 226 313 200 285 212 259 Z", cream)
        p("M 318 174 C 307 169 309 155 319 156 C 313 135 330 131 337 150 C 338 130 351 131 354 151 Q 366 142 371 155 Q 371 163 365 171 Z", red)
        p("M 371 178 L 397 187 L 369 194 Z", wheat, ink, 3.3)
        p("M 369 194 Q 386 213 371 217 Q 359 214 362 205", red, ink, 3.2)
        eye(357, 181, 5)
        p("M 323 211 Q 326 236 343 249 M 331 217 Q 334 229 341 233", nil, umber, 2.7)
        p("M 265 272 C 246 256 227 221 219 183 Q 225 174 237 188 L 258 214 Q 246 183 254 166 C 263 175 269 191 280 202 Q 275 167 290 158 C 307 180 309 232 305 256 Q 300 283 265 272 Z", sand)
        p("M 249 223 Q 265 247 279 252 M 270 216 Q 281 241 289 243 M 291 195 Q 298 221 298 235", nil, umber, 3)
        feather(113, 308, -0.75)
        feather(357, 316, 0.42)
        p("M 123 206 Q 119 186 128 169 M 183 373 Q 200 378 218 372 M 180 389 Q 191 392 200 388", nil, umber, 3, 0.75)

        p("M 435 363 Q 394 351 389 317 Q 392 306 404 317 Q 423 339 448 336", wheat)
        p("M 482 371 Q 474 412 442 426 L 427 426 Q 414 422 417 415 Q 423 408 437 408 L 448 385 M 572 370 Q 602 392 587 420 Q 580 429 566 426 Q 555 422 567 414 L 571 402 L 551 387", sand)
        p("M 424 355 C 437 326 471 321 512 329 Q 529 331 545 319 C 559 285 580 267 611 272 Q 632 275 646 300 L 677 310 Q 688 314 682 330 Q 677 345 650 350 Q 626 353 611 346 Q 587 394 530 404 C 492 417 457 397 441 382 Q 420 377 424 355 Z", wheat)
        p("M 677 312 Q 688 313 684 323 Q 676 327 670 320 Z", ink, nil)
        p("M 642 325 Q 660 330 674 325 M 598 289 Q 611 283 619 288", nil, ink, 3)
        eye(626, 303, 5.2)
        p("M 598 278 C 587 258 564 256 554 275 Q 545 290 553 319 Q 557 334 572 322 C 589 307 597 291 598 278 Z", umber)
        p("M 592 336 Q 601 345 615 347", nil, red, 7)
        p("M 608 349 L 612 361", nil, red, 4)
        e(612, 365, 6, 6, sand, umber, 3)
        p("M 461 356 Q 483 373 467 391 L 444 409 Q 433 423 420 426 Q 410 426 411 418 Q 416 406 426 402 L 444 380 M 545 379 Q 557 371 573 370 Q 583 368 589 357 L 597 351 Q 609 346 612 356 Q 613 365 602 375 Q 587 393 568 394", wheat)
        p("M 458 346 Q 476 342 490 348 M 498 390 Q 520 398 538 390 M 425 419 L 430 422 M 596 365 L 603 368", nil, umber, 2.9)
        p("M 379 354 Q 396 360 408 357 M 366 370 Q 381 376 395 373 M 636 391 Q 655 382 661 370 M 645 411 Q 662 403 668 391", nil, umber, 3, 0.73)
    }

    // q2 对牛弹琴：牛面朝奏者，手指在古琴弦上。
    func cowQin() {
        wash(sage)
        ground()
        sprig(116, 485, 0.89)
        sprig(676, 485, -1)
        cloud(438, 129, 1.08)
        // 奏者与衣摆。
        p("M 193 304 C 174 327 160 382 152 431 Q 141 452 150 466 Q 204 483 307 467 Q 333 459 330 440 Q 325 417 271 393 Q 265 340 248 311 Z", jade)
        p("M 174 451 Q 222 461 271 449 M 179 431 Q 217 437 246 425 M 174 406 Q 182 361 196 348", nil, 0x516960, 3.5)
        p("M 193 282 Q 201 298 193 309 L 217 323 L 248 306 L 239 274 Z", sand)
        p("M 188 212 C 193 190 227 181 248 199 Q 261 212 260 231 L 272 243 Q 274 250 260 253 Q 256 284 230 286 Q 211 287 194 266 Z", sand)
        p("M 188 260 C 167 244 168 204 193 186 Q 211 172 235 182 Q 252 187 255 201 Q 249 210 236 211 Q 226 223 210 223 L 204 251 L 195 266 Z", ink)
        p("M 183 197 Q 170 167 185 158 Q 205 148 217 179 Z", ink)
        p("M 183 181 Q 195 172 212 175", nil, red, 5)
        p("M 205 246 Q 191 231 189 244 Q 185 258 201 263 M 244 264 Q 251 267 256 263", nil, umber, 2.8)
        p("M 244 231 Q 250 232 254 237", nil, ink, 3)
        p("M 194 302 L 215 317 L 241 299 L 250 311 L 216 337 L 186 315 Z", cream, ink, 3.2)
        p("M 235 329 Q 255 322 268 347 L 291 369 L 321 368 L 325 388 Q 293 401 273 391 L 230 354", sage)
        p("M 318 369 Q 337 358 352 364 Q 360 369 352 375 L 347 380 L 358 380 Q 365 382 358 390 Q 343 396 324 390 Z", sand, ink, 3.4)

        // 靠近镜头的古琴、七弦和矮案。
        p("M 181 434 L 181 461 Q 186 465 196 461 L 203 433 M 412 428 L 417 460 Q 424 465 432 460 L 432 423", umber)
        p("M 171 409 Q 257 399 430 404 Q 452 404 461 414 L 458 431 Q 453 440 438 441 L 181 442 Q 164 443 163 431 Z", umber)
        p("M 177 402 L 412 394 Q 425 396 435 402 L 446 408 Q 448 417 436 424 L 193 430 Q 176 429 169 419 Q 166 410 177 402 Z", 0x95634F)
        for s in 0..<7 {
            p("M 187 \(407 + 3 * s) L 429 \(400 + 3 * s)", nil, cream, 1.15, 0.91)
        }
        p("M 187 405 L 188 427 M 429 399 L 431 420", nil, ink, 3)
        p("M 205 342 Q 199 367 231 386 Q 253 401 280 404 L 288 385 Q 263 369 253 347", jade)
        p("M 282 385 Q 299 382 313 391 Q 318 396 311 400 L 300 399 L 316 406 Q 322 411 314 414 Q 296 415 280 404 Z", sand, ink, 3.4)
        p("M 292 397 L 304 401 M 284 389 L 279 400", nil, umber, 2.5)
        p("M 329 328 Q 346 325 353 313 M 349 345 Q 366 343 378 326 M 370 363 Q 393 360 405 340", nil, moss, 3, 0.76)

        // 牛伏卧，牛角、长耳、宽鼻和偶蹄均可见。
        p("M 646 397 Q 683 392 680 363 Q 679 350 690 341", nil, umber, 4)
        p("M 685 344 Q 685 326 703 325 Q 702 339 685 350 Z", umber, ink, 3)
        p("M 504 344 C 533 309 614 313 649 343 Q 683 372 658 420 Q 640 455 575 453 L 483 452 Q 459 449 460 433 Q 462 418 482 419 Z", wheat)
        p("M 581 426 C 585 396 615 385 636 401 Q 649 409 637 425 L 658 431 Q 668 444 652 451 L 595 453", sand)
        p("M 502 417 Q 514 443 493 449 L 473 450 Q 459 447 459 436 Q 460 431 470 428 L 479 415", sand)
        p("M 466 434 Q 478 433 484 443 L 480 449 M 642 435 Q 653 435 657 443", nil, umber, 3.2)
        p("M 528 328 Q 552 317 575 321 Q 572 345 549 352 Q 534 356 523 344 Z M 650 348 Q 665 366 665 384 Q 640 390 630 374 Q 624 363 631 351 Z", umber, nil, 1, 0.67)
        p("M 474 326 C 453 319 439 302 442 276 Q 455 294 481 305 Z M 498 316 C 506 301 526 292 532 273 Q 539 303 515 330 Z", cream, ink, 3.7)
        p("M 476 326 Q 452 307 428 321 Q 435 342 463 347 M 507 326 Q 530 311 550 321 Q 550 343 521 348", umber)
        p("M 447 360 C 444 340 457 320 484 317 Q 516 317 529 341 Q 536 359 520 389 Q 508 414 476 412 Q 445 407 439 386 Z", sand)
        p("M 443 366 Q 455 354 473 355 Q 486 355 493 364 Q 499 383 485 396 Q 472 406 453 397 Q 435 388 443 366 Z", cream, ink, 3.3)
        e(451, 376, 3.2, 4.7, umber, nil)
        e(474, 371, 3.2, 4.7, umber, nil)
        eye(504, 352, 4.8)
        p("M 496 342 Q 506 336 513 342 M 451 385 Q 466 393 480 384 M 484 326 Q 490 333 488 340", nil, umber, 2.8)
    }

    // q3 井底之蛙：井的前壁剖开，顶部只看见一小片天。
    func frogWell() {
        wash(sky)
        ground(sage)
        sprig(162, 422, 1.16)
        sprig(650, 435, -1.25)
        sprig(219, 511, 0.75)
        sprig(588, 509, -0.77)
        e(402, 490, 197, 26, moss, nil, 1, 0.19)
        p("M 214 178 L 238 444 Q 246 496 382 516 Q 490 522 555 482 L 584 181 Z", 0xC2B392)
        p("M 253 184 Q 258 150 401 144 Q 516 144 552 179 L 527 426 Q 514 477 398 487 Q 278 477 278 425 Z", 0x6A7E72)
        p("M 271 196 Q 369 224 532 188 L 512 407 Q 493 446 412 460 Q 317 448 298 416 Z", 0x7F9080, nil)
        p("M 312 210 Q 395 232 468 210 L 490 437 Q 400 483 317 433 Z", 0xA2A88A, nil, 1, 0.76)
        p("M 268 237 Q 382 276 539 235 M 272 277 Q 387 315 535 276 M 275 324 Q 389 359 530 322 M 280 366 Q 390 402 525 366 M 286 412 Q 386 451 523 409", nil, 0x4F6159, 3, 0.78)
        p("M 335 252 L 338 291 M 448 251 L 446 290 M 386 303 L 389 339 M 502 286 L 500 329 M 309 333 L 313 372 M 462 341 L 461 378 M 364 389 L 365 432 M 495 378 L 488 420", nil, 0x4F6159, 2.8, 0.76)
        e(406, 440, 114, 39, 0x829E93, 0x536F64, 3.3)
        p("M 315 438 Q 342 433 361 435 M 440 451 Q 470 454 496 446 M 351 456 Q 373 453 381 455 M 467 428 Q 485 430 495 434", nil, 0xD6E0C5, 2.6, 0.84)
        // 下方的蛙仰头，前趾张开。
        p("M 367 416 Q 345 399 332 413 Q 318 428 342 438 L 361 440 Q 362 448 348 451 M 430 416 Q 453 399 467 412 Q 481 427 458 440 L 444 442 Q 446 450 459 451", moss, ink, 3.5)
        p("M 352 427 Q 353 394 367 384 C 359 357 383 347 395 365 Q 411 361 423 365 C 434 348 454 358 449 383 Q 465 397 454 418 Q 440 440 400 443 Q 363 447 352 427 Z", sage)
        p("M 369 416 Q 395 432 442 409 Q 440 435 406 439 Q 379 445 369 416 Z", cream, nil)
        p("M 368 404 Q 396 420 441 398", nil, ink, 3)
        e(380, 373, 10.5, 10.5, cream, moss, 2.5)
        e(436, 373, 10.5, 10.5, cream, moss, 2.5)
        eye(382, 369, 4.5)
        eye(434, 369, 4.5)
        p("M 386 421 Q 389 433 383 440 L 374 449 M 383 440 L 385 451 M 427 424 Q 427 435 435 443 L 445 448 M 435 443 L 434 453", nil, moss, 3.1)
        p("M 390 391 L 392 391 M 414 389 L 417 389", nil, moss, 2.9)
        // 保留左右井壁与底部石台，中段剖面敞开。
        p("M 212 174 Q 227 193 257 201 L 285 433 Q 287 453 311 463 Q 366 490 428 484 Q 501 482 525 446 L 548 203 Q 573 197 588 175 L 568 441 Q 567 472 545 486 Q 489 527 400 525 Q 268 525 233 471 Q 229 460 227 435 Z", 0xCCBE9F)
        p("M 219 240 Q 236 252 263 256 M 222 289 Q 236 300 269 305 M 226 341 Q 243 352 275 358 M 229 393 Q 245 404 280 409 M 233 443 Q 254 454 290 451 M 245 480 Q 286 486 310 465 M 304 512 Q 315 500 328 474 M 372 524 L 376 484 M 448 521 L 444 482 M 510 505 Q 500 491 493 467 M 564 455 Q 541 459 523 449 M 570 403 Q 542 417 529 413 M 573 354 Q 551 367 534 367 M 577 303 Q 557 317 540 317 M 582 250 Q 564 265 545 266", nil, soft, 3, 0.88)
        // 厚井口衬在小椭圆天光外；云朵只出现在井口，不盖住剖面。
        e(400, 176, 191, 55, 0xD9C9A8)
        e(400, 174, 151, 34, sky)
        e(443, 169, 12, 12, 0xDDA867, nil, 1, 0.92)
        cloud(322, 158, 0.68)
        p("M 226 159 L 254 164 M 266 139 L 286 150 M 329 126 L 339 143 M 400 121 L 402 140 M 473 126 L 468 143 M 539 139 L 518 153 M 575 159 L 546 166 M 222 194 L 253 185 M 272 214 L 292 198 M 341 226 L 349 207 M 413 231 L 411 209 M 475 225 L 467 207 M 537 214 L 519 197 M 577 192 L 549 185", nil, soft, 2.9)
    }

    // q4 掩耳盗铃：耳朵上的手与抓铃柄的手分处脸的两侧。
    func coveredEarBell() {
        wash(sand)
        ground()
        sprig(130, 491, 0.91)
        sprig(676, 487, -0.9)
        // 木架和悬铃。
        p("M 612 147 L 641 147 L 641 474 Q 631 489 612 477 Z", 0xA97751)
        p("M 132 131 Q 242 120 373 125 Q 530 130 662 120 L 664 149 Q 517 156 372 152 Q 228 149 133 157 Z", 0xB18056)
        p("M 151 144 Q 233 137 289 140 M 509 144 Q 569 144 616 139 M 627 166 L 626 244 M 626 369 L 628 465", nil, umber, 3)
        p("M 641 182 L 658 166 L 658 154 L 642 158 M 587 153 L 612 182 L 612 161 L 605 153", sand, ink, 3)
        p("M 583 474 L 670 474 L 679 490 Q 648 503 573 493 Z", 0xC0B396, ink, 3.5)
        p("M 471 152 Q 468 170 478 179 Q 490 180 492 157", nil, ink, 6)
        p("M 482 177 Q 478 194 489 198 Q 505 194 499 180 Q 490 169 482 177 Z", wheat, ink, 3.8)
        p("M 490 193 C 513 188 533 203 537 224 Q 542 250 561 264 L 564 274 C 551 286 510 294 483 285 Q 472 281 472 272 C 483 254 469 227 478 208 Q 483 197 490 193 Z", wheat)
        p("M 479 217 Q 505 220 529 208 M 481 252 Q 513 254 545 240 M 489 226 Q 490 243 493 248", nil, umber, 3)
        p("M 473 272 Q 507 251 559 259 Q 570 264 564 274 Q 538 293 489 287 Q 474 285 473 272 Z", 0xA77448)
        p("M 489 275 Q 522 263 550 266", nil, sand, 3.4)
        p("M 520 279 L 526 297", nil, ink, 4)
        e(527, 298, 7.5, 7, 0xA77448, ink, 3)
        p("M 556 199 Q 572 211 576 231 M 569 186 Q 592 204 597 228 M 555 306 Q 546 319 525 321", nil, umber, 3.3, 0.78)

        // 踮脚的偷铃人；前后双臂在轮廓上保持分离。
        p("M 235 414 Q 227 448 203 461 L 188 466 Q 178 466 178 459 Q 188 445 199 434 L 205 402 M 334 412 Q 350 432 345 450 L 368 460 Q 379 469 367 478 Q 352 483 324 468 Q 312 462 318 450 L 312 433", 0x5C6051)
        p("M 195 462 Q 180 474 155 478 Q 145 478 148 467 Q 153 455 176 452 L 188 449 Z M 356 456 Q 372 451 387 460 Q 400 469 388 476 Q 376 483 352 478 Z", ink, ink, 3)
        p("M 245 296 C 203 312 194 340 183 384 L 163 424 Q 218 449 278 453 Q 321 455 348 432 Q 321 405 324 367 L 332 331 L 293 298 Z", jade)
        p("M 194 405 Q 251 431 316 414 M 214 345 Q 207 375 197 390 M 272 418 Q 295 419 311 414", nil, 0x4D675D, 3.4)
        p("M 268 286 L 256 326 L 279 337 L 309 311 L 304 277 Z", sand)
        p("M 289 323 Q 315 326 335 305 L 377 248 L 404 263 Q 378 329 347 353 Q 322 376 282 362", sage)
        p("M 375 250 L 389 230 L 409 245 L 401 267 Z", cream)
        p("M 394 232 L 432 203 Q 443 184 457 183 Q 470 179 472 185 Q 471 190 464 193 L 480 192 Q 488 194 482 201 L 468 209 Q 457 216 445 218 L 409 251 Z", sand, ink, 3.5)
        p("M 448 202 Q 456 201 462 198", nil, umber, 2.6)
        p("M 259 225 C 269 203 296 198 317 213 Q 333 225 332 245 L 347 256 Q 351 264 337 267 Q 333 298 309 305 Q 280 312 263 284 Z", sand)
        p("M 261 282 Q 233 268 234 242 Q 234 207 269 197 Q 310 187 326 221 Q 314 224 306 219 Q 301 239 279 240 L 278 264 L 269 284 Z", ink)
        p("M 252 204 Q 244 181 257 174 Q 271 163 289 176 L 292 194 Z", ink)
        p("M 251 195 L 283 186", nil, red, 5)
        p("M 314 242 Q 323 234 329 241 M 318 281 Q 324 284 331 277", nil, ink, 2.9)
        eye(325, 250, 4)
        p("M 265 298 L 281 319 L 305 305 L 313 318 L 280 343 L 254 316 Z", cream, ink, 3.4)
        // 另一只手完整盖住耳部。
        p("M 250 321 Q 230 325 215 350 Q 211 370 228 379 Q 253 390 274 350 L 286 289 L 263 278 Q 247 301 240 325", jade)
        p("M 257 286 L 262 270 L 286 278 L 282 293 Z", cream)
        p("M 262 271 Q 250 263 253 245 Q 255 232 261 235 L 264 250 L 265 231 Q 268 224 273 230 L 275 247 L 279 233 Q 284 230 286 238 L 284 254 Q 294 244 298 251 Q 299 255 289 265 Q 287 278 282 281 Z", sand, ink, 3.4)
        p("M 263 252 L 267 257 M 275 249 L 276 256 M 222 352 Q 227 360 236 361 M 205 385 Q 218 389 230 385", nil, umber, 2.7)
    }

    // q5 画蛇添足：摊开的纸面、纸上蛇身和正添脚的毛笔。
    func snakeFeet() {
        wash(sand)
        p("M 113 447 Q 401 483 692 389 M 136 470 Q 309 505 486 481 M 521 472 Q 615 455 681 432", nil, soft, 2.6, 0.37)
        p("M 115 205 Q 335 169 584 162 L 676 421 Q 424 473 175 496 Z", umber, nil, 1, 0.14)
        p("M 105 191 Q 311 153 581 154 L 665 415 Q 422 452 172 486 Z", cream)
        p("M 116 198 Q 345 166 575 162 M 179 477 Q 376 454 500 436 M 175 482 Q 185 466 167 455", nil, wheat, 2.6, 0.85)
        p("M 558 438 L 665 415 Q 647 438 627 453 Q 603 459 558 438 Z", sand, ink, 3.5)

        // 只添一只脚，保留其余蛇身完整，避免被看成蜥蜴。
        p("M 442 300 Q 460 328 472 356 L 455 372 M 472 356 L 474 377 M 472 356 L 489 369", nil, ink, 7)
        p("M 186 397 C 214 387 236 371 228 352 C 217 326 192 303 208 273 C 225 240 260 239 286 261 C 318 284 333 331 364 321 C 391 312 382 263 418 245 Q 445 228 472 250 Q 497 267 493 293 C 489 319 456 329 441 306 Q 434 293 446 283 Q 427 268 417 298 C 407 329 404 356 375 365 C 320 379 293 327 269 297 C 248 270 228 284 244 314 C 277 369 247 391 186 397 Z", sage)
        p("M 211 388 Q 257 371 234 326 M 235 285 Q 249 270 267 287 C 296 313 317 371 368 351 Q 391 342 401 309 M 419 272 Q 438 251 456 271", nil, moss, 3.6)
        p("M 248 247 L 245 259 M 271 251 L 265 267 M 290 267 L 281 277 M 305 284 L 295 296 M 324 306 L 313 318 M 349 323 L 345 338 M 375 315 L 377 329 M 387 287 L 398 291 M 401 264 L 410 272", nil, moss, 3.1)
        e(478, 280, 8.6, 8, cream, moss, 2.6)
        eye(480, 281, 4.25)
        p("M 474 300 Q 483 302 490 298 M 491 300 Q 501 305 510 302 L 516 298 M 510 302 L 518 308", nil, red, 2.8)

        // 笔尖在多余的脚上；使用靠边的持笔手保留蛇头。
        p("M 616 205 Q 640 158 663 138 L 701 150 L 721 182 Q 696 199 676 222 L 640 246 Z", jade)
        p("M 618 205 L 637 188 L 674 221 L 648 246 Z", cream)
        p("M 633 196 L 664 223 M 669 158 Q 687 167 695 178", nil, moss, 3)
        p("M 628 201 Q 610 198 590 212 L 551 225 Q 539 229 544 238 Q 549 246 564 244 L 588 237 L 575 251 Q 569 264 581 267 Q 589 271 603 257 L 625 251 Q 645 247 655 223 Z", sand)
        p("M 630 211 L 638 219 M 605 246 Q 615 241 623 242", nil, umber, 2.8)
        p("M 491 348 L 510 317 L 625 176 Q 631 169 637 174 Q 643 178 637 187 L 522 329 Z", 0xAE764A, ink, 3.6)
        p("M 520 314 L 630 181", nil, wheat, 2.4)
        p("M 500 331 L 512 317 L 524 327 L 512 340 Z", wheat, ink, 3.1)
        p("M 500 332 Q 492 337 487 352 L 474 377 Q 496 365 513 342 Z", ink, ink, 2.6)
        p("M 489 359 Q 493 348 503 341", nil, soft, 2.4)
        p("M 623 213 Q 615 207 604 215 L 578 234 Q 567 242 572 251 Q 578 258 586 253 L 608 239 Q 622 245 638 232", sand, ink, 3.5)
        p("M 576 238 Q 580 238 583 243", nil, umber, 2.5)
        // 左上角的砚台压住纸张。
        p("M 111 169 Q 131 150 184 142 Q 208 144 221 162 L 235 184 Q 228 206 151 219 Q 123 221 111 202 Z", 0x68706A)
        p("M 112 173 Q 145 152 188 150 Q 209 150 219 166 L 226 180 Q 215 196 157 208 Q 132 212 120 201 Z", 0x87908A)
        p("M 130 175 Q 149 162 188 157 Q 203 158 209 167 L 214 178 Q 199 193 152 199 Q 138 201 134 194 Z", 0x454947, ink, 3)
        p("M 145 184 Q 165 171 190 171 M 160 188 Q 177 183 193 182", nil, 0xA3A29A, 2.3, 0.73)
    }
}

enum RenderError: Error {
    case context, image, encoder, output
}

func render(_ scene: (Drawing) -> Void) throws -> Data {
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
    scene(Drawing(c: context))
    guard let image = context.makeImage() else { throw RenderError.image }
    let buffer = NSMutableData()
    guard let encoder = CGImageDestinationCreateWithData(buffer, UTType.png.identifier as CFString, 1, nil)
    else { throw RenderError.encoder }
    CGImageDestinationAddImage(encoder, image, nil)
    guard CGImageDestinationFinalize(encoder) else { throw RenderError.output }
    return buffer as Data
}

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let folder = root.appendingPathComponent("public/fixtures/idiom-001", isDirectory: true)
let scenes: [(Drawing) -> Void] = [
    { $0.chickenDog() }, { $0.cowQin() }, { $0.frogWell() }, { $0.coveredEarBell() }, { $0.snakeFeet() },
]

do {
    let images = try scenes.map(render)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    for (index, image) in images.enumerated() {
        let filename = "q\(index + 1).png"
        try image.write(to: folder.appendingPathComponent(filename), options: .atomic)
        print("public/fixtures/idiom-001/\(filename)  \(width) × \(height)")
    }
} catch {
    FileHandle.standardError.write(Data("生成离线题图失败：\(error)\n".utf8))
    exit(EXIT_FAILURE)
}
