#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p local
if [[ "${1:-}" != --prepared ]]; then
  python3 src/type.py
  python3 src/mix.py
fi
clang++ -O3 -std=c++17 -fobjc-arc -framework Foundation -framework Metal -I/opt/homebrew/include -L/opt/homebrew/lib -lpng src/film.mm -o local/render
dest=outputs/newyear/last-2026
mkdir -p "$dest"
n=1
for old in "$dest"/v*; do
  ver=${old##*/v}
  if [[ "$ver" =~ ^[0-9]+$ ]] && ((10#$ver >= n)); then n=$((10#$ver + 1)); fi
done
dir=$dest/$(printf 'v%03d' "$n")
mkdir "$dir"
echo "Rendering $dir"
cp content/episodes/last-2026.json "$dir/episode.json"
local/render | ffmpeg -hide_banner -loglevel warning -nostdin -f rawvideo -pixel_format bgra -video_size 1080x1920 -framerate 60 -i pipe:0 -i local/mix.wav -map 0:v -map 1:a -vf 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p' -c:v libx264 -crf 18 -preset veryfast -g 120 -colorspace bt709 -color_trc bt709 -color_primaries bt709 -c:a aac -b:a 256k -ar 48000 -movflags +faststart -metadata title='2026，最后一道语文题' -metadata artist='小山芝士' "$dir/render.mp4"
mv "$dir/render.mp4" "$dir/video.mp4"
local/render --cover | ffmpeg -v error -f rawvideo -pixel_format bgra -video_size 1080x1920 -i pipe:0 -frames:v 1 -q:v 1 "$dir/cover.jpg"
ffmpeg -v error -i "$dir/video.mp4" -vf "scale=720:1280:flags=lanczos,fps=30" -c:v libx264 -crf 21 -preset veryfast -movflags +faststart -c:a copy "$dir/mobile.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,sample_rate,channels,duration:format=size,duration -of json "$dir/video.mp4" > "$dir/streams.json"
echo "$dir/video.mp4"
