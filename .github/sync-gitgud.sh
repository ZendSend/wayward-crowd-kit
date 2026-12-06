#!/usr/bin/env bash
# Two-way sync between GitGud (the main copy) and GitHub (the mirror Claude works through).
# Run by .github/workflows/sync-gitgud.yml. Rules:
# - A branch or tag that is newer on one side is copied to the other (fast-forward only).
# - A branch on only one side is copied to the other. To delete a branch, delete it on GitHub
#   (the delete event removes it on GitGud too); a branch deleted only on GitGud comes back.
# - If both sides changed the same branch differently, GitGud wins. GitHub's version is kept
#   as a branch named github-conflict/<branch>-<time>, so nothing is lost.
# - Tags are never deleted. A tag that differs: GitGud wins.
set -euo pipefail
gg="${GG_URL:-https://oauth2:${TOKEN}@gitgud.io/${GITGUD_PROJECT}.git}"
gh="${GH_URL:-origin}"
if [ -n "${GH_SYNC_TOKEN:-}" ] && [ "$gh" = origin ]; then
  # A personal token makes these pushes start the usual workflows (deploys, builds). GITHUB_TOKEN pushes don't.
  git config --unset-all http.https://github.com/.extraheader || true
  gh="https://x-access-token:${GH_SYNC_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
fi

if [ "${EVENT_NAME:-}" = delete ] && [ "${REF_TYPE:-}" = branch ] && [ -n "${DELETED_REF:-}" ]; then
  echo "Branch $DELETED_REF was deleted on GitHub; deleting it on GitGud."
  git push "$gg" ":refs/heads/$DELETED_REF" || echo "::warning::Couldn't delete $DELETED_REF on GitGud (protected, or already gone)."
fi

git for-each-ref --format='delete %(refname)' refs/gh refs/gg refs/ghtags refs/ggtags | git update-ref --stdin
git fetch -q --no-tags "$gh" '+refs/heads/*:refs/gh/*' '+refs/tags/*:refs/ghtags/*'
git fetch -q --no-tags "$gg" '+refs/heads/*:refs/gg/*' '+refs/tags/*:refs/ggtags/*'

stamp=$(date -u +%Y%m%d-%H%M)
to_gh=(); to_gg=()
sha() { git rev-parse -q --verify "$1^{}" 2>/dev/null || true; }
for b in $(git for-each-ref --format='%(refname)' refs/gh refs/gg | sed -E 's#^refs/g[hg]/##' | sort -u); do
  h=$(sha "refs/gh/$b"); g=$(sha "refs/gg/$b")
  if [ "$h" = "$g" ]; then continue
  elif [ -z "$h" ]; then echo "New on GitGud: $b"; to_gh+=("refs/gg/$b:refs/heads/$b")
  elif [ -z "$g" ]; then echo "New on GitHub: $b"; to_gg+=("refs/gh/$b:refs/heads/$b")
  elif git merge-base --is-ancestor "$h" "$g"; then echo "Newer on GitGud: $b"; to_gh+=("refs/gg/$b:refs/heads/$b")
  elif git merge-base --is-ancestor "$g" "$h"; then echo "Newer on GitHub: $b"; to_gg+=("refs/gh/$b:refs/heads/$b")
  else
    echo "::warning::$b changed on both sides. GitGud wins; GitHub's version is saved as github-conflict/$b-$stamp."
    to_gh+=("refs/gh/$b:refs/heads/github-conflict/$b-$stamp" "+refs/gg/$b:refs/heads/$b")
  fi
done
for t in $(git for-each-ref --format='%(refname)' refs/ghtags refs/ggtags | sed -E 's#^refs/g[hg]tags/##' | sort -u); do
  h=$(git rev-parse -q --verify "refs/ghtags/$t" || true); g=$(git rev-parse -q --verify "refs/ggtags/$t" || true)
  if [ "$h" = "$g" ]; then continue
  elif [ -z "$g" ]; then to_gg+=("refs/ghtags/$t:refs/tags/$t")
  elif [ -z "$h" ]; then to_gh+=("refs/ggtags/$t:refs/tags/$t")
  else echo "::warning::Tag $t differs. GitGud wins."; to_gh+=("+refs/ggtags/$t:refs/tags/$t")
  fi
done

if [ ${#to_gg[@]} -gt 0 ]; then git push "$gg" "${to_gg[@]}"; fi
if [ ${#to_gh[@]} -gt 0 ]; then git push "$gh" "${to_gh[@]}"; fi
echo "In sync: ${#to_gg[@]} update(s) to GitGud, ${#to_gh[@]} to GitHub."
