#!/bin/bash
# Builds the app on a Mac and compresses it. With --publish, also makes it the
# newest release on GitHub, which the app's Update button then offers.
set -euo pipefail
cd "$(dirname "$0")/.."

repository=kleongf/brain-dump
publish=${1:-}

if [ "$publish" = --publish ]; then
  git fetch --quiet origin main
  if [ -n "$(git status --porcelain)" ] || [ "$(git rev-parse HEAD)" != "$(git rev-parse FETCH_HEAD)" ]; then
    echo "Only the newest version of main can be published. Run: git switch main && git pull" >&2
    exit 1
  fi
fi

# One more than the last release, or 0.1.1 for the first.
newest=$(gh api "repos/$repository/releases?per_page=100" --jq '[.[].tag_name | capture("^v0\\.1\\.(?<n>[0-9]+)$").n | tonumber] | max // 0')
version="0.1.$((newest + 1))"

npm run package -- "--config.extraMetadata.version=$version"

app="dist/mac-arm64/Brain Dump.app"
zip="dist/brain-dump-$version.zip"
codesign --verify --deep --strict "$app"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"
lipo -archs "$app/Contents/Resources/uv" | grep -q arm64
rm -f dist/*.zip
ditto -c -k --keepParent "$app" "$zip"
echo "Built $zip"

# On GitHub's Mac, a version is only published if it can replace the one before.
if [ -n "${CI:-}" ]; then npm run test:packaged -- --trace off; fi

if [ "$publish" = --publish ]; then
  # What changed, one line for each commit. The app shows these lines, so
  # those that only change tests or texts for developers are left out.
  if [ "$newest" -gt 0 ]; then
    git fetch --quiet origin "refs/tags/v0.1.$newest:refs/tags/v0.1.$newest"
    notes=$(git log --no-merges --format='* %s' "v0.1.$newest..HEAD" -- \
      ':!tests' ':!python/tests' ':!.github' ':!build/release.sh' ':!*.md')
  else
    notes='* The first version'
  fi
  gh release create "v$version" "$zip" --repo "$repository" --target "$(git rev-parse HEAD)" \
    --title "Version $version" --notes "$notes" --latest
fi
