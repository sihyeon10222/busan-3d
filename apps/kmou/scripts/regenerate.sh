#!/bin/bash
# 캠퍼스의 자료를 차례대로 모두 다시 만든다. 서로 기다릴 것이 없는 것은 함께 돌린다. 8분쯤.
# 실행: bash scripts/regenerate.sh [--keep-rooms]   (--keep-rooms = 실내를 다시 짓지 않고 배와 층 안내만 잇는다)
# 처음 한 번은 bootstrap_data.py와 extract_osm.py를 먼저 돌려야 한다(README의 "자료").
set -euo pipefail
cd "$(dirname "$0")/.."
run() { ../.venv/bin/python -I "scripts/$1.py" "${@:2}" > "work/log/$1.log" 2>&1 || { echo "실패: $1"; tail -20 "work/log/$1.log"; return 1; }; echo "$(date +%T) $1"; }
# 함께 돌린 것 가운데 하나라도 실패하면 멈춘다
all() { local jobs=() ok=0; for n in "$@"; do run $n & jobs+=($!); done; for j in "${jobs[@]}"; do wait "$j" || ok=1; done; return $ok; }
mkdir -p work/log
all bake_materials bake_room_materials bake_stains make_trees build_ground
all build_sights build_decals build_buildings
if [ "${1:-}" = --keep-rooms ]; then run build_props; else all build_props build_interiors; fi
run build_ships
run build_directory
run build_trees
run build_life
for kind in campus global vegetation life; do node scripts/pack.mjs "$kind" > "work/log/pack_$kind.log" 2>&1; echo "$(date +%T) pack $kind"; done
all bake_mirror bake_shade
run bake_lamps
run bake_shore
