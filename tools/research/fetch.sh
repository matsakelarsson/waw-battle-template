#!/bin/sh
# Fetches what a battle's research scripts read into research/downloads/ (out
# of git). Each piece of research keeps its own block in research/fetch.d/*.sh;
# this runs them all in turn, from research/, and stops at the first that fails.
#   sh tools/research/fetch.sh            # fetch what is missing
#   REFETCH=1 sh tools/research/fetch.sh  # fetch everything again
set -e
cd "$(dirname "$0")/../../research"
for f in fetch.d/*.sh; do
  echo "== $f"
  sh "$f"
done
