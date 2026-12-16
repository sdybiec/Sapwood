#!/usr/bin/env bash
# The EMF canary (ADR 0046): re-records every conformance trace on the newest Java EMF releases on
# Maven Central, without changing the pinned baseline, and fails, listing the traces whose
# behavior changed, if any did. A trace whose only change is the "oracle" line naming the
# release is not a change of behavior.
#
# Run from anywhere; it builds in this folder and leaves the re-recorded traces in the working
# tree for review. EMF_ECORE_VERSION and the like choose other versions than the newest.
set -euo pipefail
cd "$(dirname "$0")"

latest() {
  curl -fsS --retry 5 --retry-delay 10 --retry-all-errors "https://repo.maven.apache.org/maven2/org/eclipse/emf/$1/maven-metadata.xml" \
    | sed -n 's:.*<release>\(.*\)</release>.*:\1:p'
}
pinned() {
  sed -n "s:.*<$1>\(.*\)</$1>.*:\1:p" pom.xml
}

declare -A artifact=(
  [emf.ecore.version]=org.eclipse.emf.ecore
  [emf.xmi.version]=org.eclipse.emf.ecore.xmi
  [emf.change.version]=org.eclipse.emf.ecore.change
  [emf.edit.version]=org.eclipse.emf.edit
  [emf.common.version]=org.eclipse.emf.common
)
overrides=()
newer=0
for property in emf.ecore.version emf.xmi.version emf.change.version emf.edit.version emf.common.version; do
  variable=$(echo "$property" | tr 'a-z.' 'A-Z_')
  version=${!variable:-$(latest "${artifact[$property]}")}
  if [ -z "$version" ]; then
    echo "could not find the newest ${artifact[$property]}" >&2
    exit 2
  fi
  baseline=$(pinned "$property")
  if [ "$version" != "$baseline" ]; then
    newer=1
    echo "${artifact[$property]}: $version (baseline $baseline)"
  else
    echo "${artifact[$property]}: $version (the baseline)"
  fi
  overrides+=("-D$property=$version")
done
if [ "$newer" = 0 ]; then
  echo "the baseline is the newest release: nothing to compare"
fi

mvn -B -q install -DskipTests "${overrides[@]}"
mvn -B -q -pl sapwood-conformance-harness org.codehaus.mojo:exec-maven-plugin:java "${overrides[@]}"

cd ..
# Traces and fixtures whose content changed beyond the line naming the oracle.
changed=$(git diff --name-only -I '"oracle" : ' -- conformance | while read -r file; do
  if [ -n "$(git diff -I '"oracle" : ' -- "$file")" ]; then echo "$file"; fi
done)
added=$(git ls-files --others --exclude-standard -- conformance)
if [ -n "$changed$added" ]; then
  echo "behavior differs from the baseline in:"
  printf '%s\n' $changed $added
  git diff -I '"oracle" : ' --stat -- conformance
  exit 1
fi
echo "no behavior change: every trace is as the baseline recorded it"
