"""Build a local contact sheet of the opening, three reveals and closing."""
import argparse
import json
from pathlib import Path
from subprocess import run


def review(folder):
    manifest = json.loads((folder / 'manifest.json').read_text())
    scenes = manifest['timeline']
    long = next((scene for scene in scenes[1:9] if len(scene['line']) == 7), scenes[5])
    checkpoints = [0, scenes[0]['countdown'] + 1, scenes[0]['reveal'] + 8, scenes[0]['end'] - 1,
                   scenes[1]['start'] + 10, long['reveal'] - 1, long['reveal'] + 9, long['end'] - 1,
                   scenes[-1]['countdown'] + 1, scenes[-1]['reveal'] + 8, scenes[-1]['end'] - 1,
                   manifest['quality']['frames'] - 1]
    select = '+'.join(f'eq(n,{n})' for n in checkpoints)
    run(['ffmpeg', '-v', 'error', '-y', '-i', folder / 'video.mp4', '-vf',
         f"select='{select}',scale=270:480,tile=4x3", '-frames:v', '1', '-q:v', '2', folder / 'review.jpg'],
        check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, nargs='+')
    for version in parser.parse_args().folder:
        review(version)
