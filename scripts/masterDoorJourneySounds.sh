#!/bin/bash
# Cut and level the chosen door-journey takes (src/scripts/buildDoorJourneySounds.ts) into the files the kiosk plays.
#
#   bash scripts/masterDoorJourneySounds.sh <takes folder> [out folder]
#
# The times below belong to the takes chosen on 2026-12-19; new takes need new times. Needs ffmpeg.
set -euo pipefail
TAKES="${1:?usage: masterDoorJourneySounds.sh <takes folder> [out folder]}"
OUT="${2:-$(cd "$(dirname "$0")/.." && pwd)/web/public/sfx/door-journey}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$OUT"
ff() { ffmpeg -hide_banner -v error -y "$@"; }

# level <wav> <name> <lufs|peak> <target dB> <kbps>: one fixed gain (no pumping), a -1.5 dB safety limit, then MP3.
level() {
  local now gain
  if [ "$3" = lufs ]; then now=$(ffmpeg -hide_banner -i "$1" -af ebur128 -f null - 2>&1 | awk '/^ +I:/{v=$2} END{print v}')
  else now=$(ffmpeg -hide_banner -i "$1" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \([-0-9.]*\) dB/\1/p'); fi
  gain=$(awk -v t="$4" -v n="$now" 'BEGIN{printf "%.2f", t-n}')
  ff -i "$1" -af "volume=${gain}dB,alimiter=limit=0.84:level=false:attack=2:release=60:latency=true" -ar 44100 -ac 2 -map_metadata -1 -c:a libmp3lame -b:a "${5}k" "$OUT/$2.mp3"
  echo " 🎮 [door-journey-sounds] [master] [saved] $2.mp3 gain=${gain}dB"
}

ff -ss 0.075 -t 0.5 -i "$TAKES/latch-3.mp3" -af "afade=t=in:d=0.003,afade=t=out:st=0.3:d=0.2" "$WORK/latch.wav"
level "$WORK/latch.wav" latch peak -3 128

# The wooden swing, with the glitter of a second take coming out as the door opens.
ff -i "$TAKES/open-6.mp3" -i "$TAKES/open-1.mp3" -filter_complex \
  "[0]atrim=0.13:1.38,asetpts=PTS-STARTPTS,highpass=f=70,volume=-5dB[wood];[1]atrim=0:1.0,asetpts=PTS-STARTPTS,volume=7dB,afade=t=in:d=0.12,adelay=240:all=1[glitter];[wood][glitter]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=0.9:d=0.35" "$WORK/open.wav"
level "$WORK/open.wav" open lufs -18 128

# The held flight: two C major takes crossfaded into each other, and back into the first, so 1.2 s..10.0 s repeats
# without a seam (FLIGHT_LOOP in web/src/utils/doorJourneySound.ts). The takes wrap round their own end, so join that first.
for take in 4 5; do
  ff -i "$TAKES/flight-$take.mp3" -filter_complex "[0]asplit[a][b];[a]atrim=7,asetpts=PTS-STARTPTS[x];[b]atrim=0:3,asetpts=PTS-STARTPTS[y];[x][y]concat=n=2:v=0:a=1" "$WORK/rot$take.wav"
done
ff -i "$WORK/rot4.wav" -i "$WORK/rot5.wav" -filter_complex \
  "[0]atrim=1.78:6.58,asetpts=PTS-STARTPTS,volume=-8dB,asplit[a][a2];[1]atrim=0.36:6.56,asetpts=PTS-STARTPTS,volume=-6.5dB[b];[a2]atrim=0:1.3[head];[a][b]acrossfade=d=1:c1=qsin:c2=qsin[ab];[ab][head]acrossfade=d=1.2:c1=qsin:c2=qsin,highpass=f=90" "$WORK/flight.wav"
level "$WORK/flight.wav" flight lufs -20 96

# A soft padded thump under the first note, then the chimes and their own tail.
ff -i "$TAKES/land-1.mp3" -i "$TAKES/open-5.mp3" -filter_complex \
  "[1]atrim=0.15:0.6,asetpts=PTS-STARTPTS,lowpass=f=350,volume=-9dB,afade=t=in:d=0.005,afade=t=out:st=0.2:d=0.25[thump];[0]atrim=0:4.2,asetpts=PTS-STARTPTS[chimes];[chimes][thump]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=3:d=1.2" "$WORK/land.wav"
level "$WORK/land.wav" land lufs -16 128

ff -i "$TAKES/land-quiet-3.mp3" -af "atrim=0:2.6,asetrate=44100*0.9937,aresample=44100,afade=t=out:st=1.6:d=1" "$WORK/land-quiet.wav"
level "$WORK/land-quiet.wav" land-quiet lufs -21 96

ff -i "$TAKES/path-pop-5.mp3" -af "atrim=0:0.5,afade=t=out:st=0.3:d=0.2" "$WORK/path-pop.wav"
level "$WORK/path-pop.wav" path-pop peak -8 96
