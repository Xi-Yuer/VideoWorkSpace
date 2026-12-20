"""Compare exported AAC clips and countdown ticks to the matching local mix."""
import argparse
from array import array
import json
from math import sqrt
from pathlib import Path
from subprocess import check_output


def decode(path):
    data = check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-vn',
                         '-ar', '12000', '-ac', '1', '-f', 's16le', '-'])
    return array('h', data)


def similarity(a, b):
    energy = sum(x*x for x in a) * sum(x*x for x in b)
    return sum(x*y for x, y in zip(a, b)) / sqrt(energy) if energy else 0


def check(folder):
    info = json.loads((folder / 'manifest.json').read_text())
    for f in Path('.cache').glob('*.json'):
        movie = json.loads(f.read_text()).get('movie', {})
        if movie.get('cues') == info['cues'] and movie.get('scenes') == info['timeline']:
            break
    else:
        raise ValueError('找不到本机混音缓存')
    reference = decode(Path('public') / movie['sound'])
    video = decode(folder / 'video.mp4')
    voice = []
    ticks = []
    chimes = []
    # At 12 kHz and 30 fps there are exactly 400 samples per frame.
    def compare(start, end):
        s = slice(start * 400, end * 400)
        return round(similarity(reference[s], video[s]), 4)
    for cue in movie['cues']:
        voice.append(compare(cue['start'], cue['end']))
    for i, scene in enumerate(movie['scenes']):
        if scene['reveal'] - scene['countdown'] != (90 if scene.get('reverse') else 60):
            raise ValueError('倒计时长度错误')
        chimes.append(compare(scene["reveal"], scene["reveal"]+12))
        for start in range(scene['countdown'], scene['reveal'], 30):
            ticks.append(compare(start, start + 6))
    result = {'voiceClips': len(voice), 'ticks': len(ticks), 'chimes': len(chimes),
              'minChimeCorrelation': min(chimes),
              'minVoiceCorrelation': min(voice), 'minTickCorrelation': min(ticks)}
    print(folder, result)
    if min(voice + ticks + chimes) < 0.9:
        raise ValueError('导出音轨与预览时序或内容不匹配')
    (folder / 'audio-check.json').write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, nargs='+')
    for version in parser.parse_args().folder:
        check(version)
