#!/bin/bash
# final.sh <out> <sites…>: each argument a pair of sites, tried again once if a picture is missing
S=/tmp/claude-0/s/277912194949/scratchpad; O=$1; shift
for p in "$@"; do W=960 H=576 $S/world.sh $S/ten.json $p $O > /dev/null; for q in ${p//,/ }; do n=$(ls $O/*-$q*.png 2>/dev/null | wc -l); echo "$q $n"; [ $n -lt 3 ] && W=960 H=576 $S/world.sh $S/ten.json $q $O | tail -1; done; done
