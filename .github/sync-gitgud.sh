#!/usr/bin/env bash
# Two-way sync between GitGud (the main copy) and GitHub (the mirror Claude works through).
# Run by .github/workflows/sync-gitgud.yml. Rules:
# - A branch or tag that is newer on one side is copied to the other (fast-forward only).
# - A branch on only one side is copied to the other. To delete a branch, delete it on GitHub
#   (the delete event removes it on GitGud too, but only once it is merged into main there; main is never
#   deleted); a branch deleted only on GitGud comes back unless it is merged into main. GitGud is never force-pushed.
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

# Token expiry check: opens one GitHub issue (repo owners get an email) 14 days before a token runs out.
warn_issue() {  # $1 title, $2 body
  echo "::warning::$1"
  [ -n "${GH_TOKEN:-}" ] && [ -n "${GITHUB_REPOSITORY:-}" ] || return 0
  if gh api "repos/$GITHUB_REPOSITORY/issues?state=open&per_page=100" --jq '.[].title' 2>/dev/null | grep -qxF "$1"; then return 0; fi
  gh api "repos/$GITHUB_REPOSITORY/issues" -f title="$1" -f body="$2" >/dev/null || echo "::warning::Couldn't open an issue (are Issues turned on?)."
}
days_left() { echo $(( ( $(date -ud "$1" +%s) - $(date -u +%s) ) / 86400 )); }
fix="Make a new token and replace the secret in GitHub › Settings › Secrets and variables › Actions (SETUP.md 6b/6c in wayward-guidepost). Close this issue afterwards."
if [ -z "${GG_URL:-}" ]; then
  code=$(curl -s -o /tmp/pat.json -w '%{http_code}' -H "PRIVATE-TOKEN: $TOKEN" https://gitgud.io/api/v4/personal_access_tokens/self || echo 000)
  if [ "$code" = 401 ]; then
    warn_issue "Sync: the GitGud token (GITGUD_TOKEN) has expired or was revoked" "GitGud and GitHub are no longer syncing. On gitgud.io: avatar › Preferences › Access tokens, scopes api + write_repository. $fix"
    exit 1
  elif [ "$code" = 200 ]; then
    exp=$(jq -r '.expires_at // empty' /tmp/pat.json)
    if [ -n "$exp" ] && [ "$(days_left "$exp")" -le 14 ]; then
      warn_issue "Sync: the GitGud token (GITGUD_TOKEN) expires on $exp" "After that date GitGud and GitHub stop syncing and releases stop. On gitgud.io: avatar › Preferences › Access tokens, scopes api + write_repository. $fix"
    fi
  else
    echo "::warning::Couldn't check the GitGud token's expiry (HTTP $code)."
  fi
  pcode=$(curl -s -o /dev/null -w '%{http_code}' -H "PRIVATE-TOKEN: $TOKEN" "https://gitgud.io/api/v4/projects/${GITGUD_PROJECT//\//%2F}" || echo 000)
  if [ "$pcode" = 404 ]; then
    echo "::error::gitgud.io/$GITGUD_PROJECT doesn't exist, or this token can't see it. Import the repo on GitGud under that name, or set the GITGUD_PROJECT variable to its real path."
    exit 1
  fi
  if [ -n "${GH_SYNC_TOKEN:-}" ]; then
    exp=$(curl -sI -H "Authorization: Bearer $GH_SYNC_TOKEN" "https://api.github.com/repos/$GITHUB_REPOSITORY" | tr -d '\r' | sed -n 's/^github-authentication-token-expiration: *//Ip' | cut -c1-10)
    if [ -n "$exp" ] && [ "$(days_left "$exp")" -le 14 ]; then
      warn_issue "Sync: the GitHub token (GH_SYNC_TOKEN) expires on $exp" "After that date changes from GitGud no longer start deploys. Make a new fine-grained token (this repo, Contents + Workflows read/write). $fix"
    fi
  fi
fi

# A branch deleted on GitHub is deleted on GitGud only when nothing can be lost: never main, and only if GitGud's copy
# of the branch is already part of GitGud's main (merged). Anything else stays on GitGud (and comes back to GitHub).
# Nothing else in this script deletes or force-pushes anything on GitGud.
if [ "${EVENT_NAME:-}" = delete ] && [ "${REF_TYPE:-}" = branch ] && [ -n "${DELETED_REF:-}" ]; then
  if [ "$DELETED_REF" = main ]; then
    echo "::warning::main was deleted on GitHub. GitGud's main is kept and copied back."
  elif git fetch -q --no-tags "$gg" "+refs/heads/main:refs/ggcheck/main" "+refs/heads/$DELETED_REF:refs/ggcheck/branch" 2>/dev/null \
     && git merge-base --is-ancestor refs/ggcheck/branch refs/ggcheck/main; then
    echo "Branch $DELETED_REF was deleted on GitHub and is merged into main on GitGud; deleting it on GitGud."
    git push "$gg" ":refs/heads/$DELETED_REF" || echo "::warning::Couldn't delete $DELETED_REF on GitGud (protected, or already gone)."
  else
    echo "::warning::Branch $DELETED_REF was deleted on GitHub but isn't merged into main on GitGud (or isn't there). GitGud keeps it, so it comes back to GitHub; delete it on GitGud if you really want it gone."
  fi
  git for-each-ref --format='delete %(refname)' refs/ggcheck | git update-ref --stdin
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
  # A merged branch that is gone from GitHub isn't copied back: it was just deleted there (often while this run
  # was already going), and its work is in main. It stays on GitGud.
  # GitHub's main counts too: right after a merge, GitGud's main doesn't have the merge yet (this run copies it).
  elif [ -z "$h" ] && [ "$b" != main ] && { git merge-base --is-ancestor "$g" refs/gg/main 2>/dev/null || git merge-base --is-ancestor "$g" refs/gh/main 2>/dev/null; }; then
    echo "Merged and deleted on GitHub, left on GitGud only: $b"
  elif [ -z "$h" ]; then echo "New on GitGud: $b"; to_gh+=("refs/gg/$b:refs/heads/$b")
  # The branch this delete run is about can still show on GitHub for a moment; don't copy it back to GitGud.
  elif [ -z "$g" ] && [ "$b" = "${DELETED_REF:-}" ] && [ "${EVENT_NAME:-}" = delete ]; then
    echo "Just deleted on GitHub, not copied back: $b"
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
