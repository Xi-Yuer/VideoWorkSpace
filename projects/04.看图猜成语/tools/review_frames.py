#!/usr/bin/env python3
"""Extract a fixed visual-review sheet from a delivered episode."""
import argparse
import json
from pathlib import Path
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", type=Path)
    parser.add_argument("--all", action="store_true", help="one row per question: prompt, reveal, explanation")
    args = parser.parse_args()
    root = args.version
    with (root / "manifest.json").open() as source:
        manifest = json.load(source)
    scenes = manifest["timeline"]
    def explanation(scene):
        return min(scene["transition"] - 1, scene["meaning"] + 15)

    if args.all:
        frames = [
            frame for scene in scenes
            for frame in (scene["countdown"], scene["reveal"] + 10, explanation(scene))
        ]
        grid, out = f"3x{len(scenes)}", root / "review-all.jpg"
    else:
        first, last = scenes[0], scenes[-1]
        frames = [
            first["countdown"], first["reveal"] - 1, first["reveal"] + 10,
            explanation(first), scenes[1]["countdown"],
            last["reveal"] - 1, explanation(last), manifest["quality"]["frames"] - 1,
        ]
        grid, out = "4x2", root / "review.jpg"
    frames = sorted(set(frames))
    select = "+".join(f"eq(n\\,{n})" for n in frames)
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-i", str(root / "video.mp4"),
        "-vf", f"select={select},scale=252:448:flags=lanczos,tile={grid}:padding=8:margin=8:color=0xE7DED0",
        "-frames:v", "1", "-q:v", "2", str(out),
    ], check=True)
    print(f"{out}: " + ", ".join(str(n) for n in frames))


if __name__ == "__main__":
    main()
