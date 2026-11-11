#!/bin/bash
# Usage: run-fromcfn.sh <outA> <outB> — tf synth of apps A-C into <outA>/ and D-F into <outB>/ (same names as out/, out3/)
set -u
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
TSX="mise x node@22 -- node_modules/.bin/tsx"
OA=$1; OB=$2; mkdir -p "$OA" "$OB"
for spec in "a agnostic $OA/a-agnostic" "a concrete $OA/a-concrete" "b agnostic $OA/b" "c agnostic $OA/c" \
            "d agnostic $OB/d" "d flag $OB/d-flag" "e agnostic $OB/e" "f agnostic $OB/f"; do
  set -- $spec
  $TSX run.ts "$1" tf "$3" "$2" > "$3.log" 2>&1; echo "$3 tf synth exit $?"
done
