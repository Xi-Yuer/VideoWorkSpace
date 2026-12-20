#!/usr/bin/env python3
"""Verify an exported AAC track against the exact, pre-encode PCM mix."""
import argparse
import array
import json
import math
import subprocess
import sys

FPS = 30
RATE = 16000
# MP4 muxers can round fractional milliseconds in the edit list. Encoder
# padding extends the tail; it does not justify cutting the reference short.
CLOCK_TOLERANCE = 0.001


def command(*args):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if result.returncode:
        raise ValueError(f"{args[0]} 无法读取音轨：{result.stderr.decode(errors='replace').strip()}")
    return result.stdout


def decode(file):
    pcm = array.array("h")
    pcm.frombytes(command("ffmpeg", "-v", "error", "-xerror", "-i", file, "-map", "0:a:0",
                          "-ar", str(RATE), "-ac", "1", "-f", "s16le", "-"))
    if sys.byteorder != "little":
        pcm.byteswap()
    return pcm


def probe(file, duration):
    data = json.loads(command("ffprobe", "-v", "error", "-select_streams", "a:0",
                              "-show_entries",
                              "stream=codec_name,start_time,duration,sample_rate,time_base:packet=pts,duration",
                              "-of", "json", file))
    streams = data.get("streams", [])
    if len(streams) != 1 or streams[0].get("codec_name") != "aac":
        raise ValueError("成片需要 AAC 音轨")
    stream = streams[0]
    sample_rate = int(stream.get("sample_rate", 0))
    if sample_rate <= 0:
        raise ValueError("成片音轨采样率异常")
    # AAC can have an incomplete final 1024-sample packet; its MP4 edit list
    # should nevertheless start at the same time as video.
    padding = 1024 / sample_rate
    start = float(stream.get("start_time", "nan"))
    if not math.isfinite(start) or abs(start) > 0.002:
        raise ValueError("成片音轨起点不是零")
    length = float(stream.get("duration", "nan"))
    if not math.isfinite(length) or not duration - CLOCK_TOLERANCE <= length <= duration + padding:
        raise ValueError(f"成片音轨时长 {length:.3f}s，预期 {duration:.3f}s")
    packets = data.get("packets", [])
    if not packets:
        raise ValueError("成片音轨无数据包")
    for previous, packet in zip(packets, packets[1:]):
        if abs(int(packet["pts"]) - (int(previous["pts"]) + int(previous["duration"]))) > 1:
            raise ValueError("成片音轨时间戳不连续")
    return padding


def check(file, reference, frames, boundaries):
    if frames <= 0:
        raise ValueError("总帧数无效")
    if not isinstance(boundaries, list) or not all(type(n) is int and 0 <= n <= frames for n in boundaries):
        raise ValueError("音轨片段边界无效")
    padding = probe(file, frames / FPS)
    ref, actual = decode(reference), decode(file)
    expected = round(frames * RATE / FPS)
    if abs(len(ref) - expected) > 1:
        raise ValueError("参考混音时长与时间轴不符")
    if not expected - math.ceil(CLOCK_TOLERANCE * RATE) <= len(actual) <= expected + math.ceil(padding * RATE) + 2:
        raise ValueError("成片解码音轨时长与时间轴不符")
    if len(actual) < len(ref):
        actual.extend([0] * (len(ref) - len(actual)))
    elif any(abs(x) > 240 for x in actual[len(ref):]):
        raise ValueError("成片音轨尾端超出参考混音")
    points = sorted({0, frames, *boundaries})
    checked = active = 0
    min_similarity = 1.0
    for start, end in zip(points, points[1:]):
        # Compare small windows at fixed sample offsets. One episode-wide
        # score would hide a dropped countdown tick or a shifted short line.
        windows = max(1, round((end - start) / 3))
        for i in range(windows):
            low = start + i * (end - start) / windows
            high = start + (i + 1) * (end - start) / windows
            a, b = round(low * RATE / FPS), min(len(ref), round(high * RATE / FPS))
            if a >= b:
                continue
            count = b - a
            want = ref[a:b]
            got = actual[a:b]
            energy_ref = sum(x * x for x in want)
            energy_actual = sum(y * y for y in got)
            rms_ref = math.sqrt(energy_ref / count)
            rms_actual = math.sqrt(energy_actual / count)
            checked += 1
            if rms_ref < 80:
                # AAC can leak low-level energy into adjacent quiet windows.
                mismatch = rms_actual > max(160, rms_ref * 2.5)
            else:
                active += 1
                dot = sum(x * y for x, y in zip(want, got))
                similarity = dot / math.sqrt(energy_ref * energy_actual) if energy_actual else 0
                min_similarity = min(min_similarity, similarity)
                mismatch = similarity < 0.90 or not 0.65 <= rms_actual / rms_ref <= 1.45
            if mismatch:
                raise ValueError(f"音轨片段 {low / FPS:.3f}–{high / FPS:.3f}s 与参考混音不同步或波形不符")
    if not active:
        raise ValueError("参考混音静音，无法证实成片音轨")
    return {"checkedWindows": checked, "activeWindows": active, "minSimilarity": round(min_similarity, 4)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file")
    parser.add_argument("reference")
    parser.add_argument("--frames", type=int, required=True)
    parser.add_argument("--boundaries", default="[]", help="片段边界帧号的 JSON 数组")
    args = parser.parse_args()
    try:
        print(json.dumps(check(args.file, args.reference, args.frames, json.loads(args.boundaries))))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
