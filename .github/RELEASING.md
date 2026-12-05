# Releasing `@higgsfield/client`

`.github/workflows/publish.yml` publishes to npm when a GitHub release is created
(or on manual dispatch with an existing tag). The workflow refuses to publish unless
the tag is a semver `v*` tag, the tagged commit is reachable from `main`, and the tag
matches `package.json`. The `publish` job then waits for approval in the
`npm-publish` environment before it can read `NPM_TOKEN`.

These checks only hold if the repository settings below are in place. A workflow
file in a tagged commit can be edited, so the token must be unreachable from any job
that does not pass the environment's rules.

## Required GitHub settings

1. **Environment `npm-publish`** (Settings → Environments → New environment)
   - Required reviewers: the SDK maintainers. Enable "Prevent self-review".
   - Deployment branches and tags: "Selected branches and tags", add tag rule `v*`
     (and branch `main` only if manual dispatch from `main` is wanted).
   - Environment secret: `NPM_TOKEN` (an npm granular automation token scoped to
     `@higgsfield/client` with publish rights only).
2. **Remove the repository-level `NPM_TOKEN`** (Settings → Secrets and variables →
   Actions → Repository secrets) and any organization secret of that name shared with
   this repo, so only the `npm-publish` environment can read it.
3. **Tag ruleset** (Settings → Rules → Rulesets → New tag ruleset)
   - Target: `refs/tags/v*`, enforcement Active.
   - Restrict creations, updates and deletions; bypass list limited to the release
     maintainers.
   - Block force pushes.
4. **Branch ruleset on `main`**: require pull requests with at least one approving
   review and block force pushes, so "reachable from `main`" means "reviewed".
5. **Actions settings**: Settings → Actions → General → Workflow permissions set to
   "Read repository contents and packages permissions".

## Optional: npm trusted publishing

npm trusted publishing (OIDC) removes the long-lived `NPM_TOKEN` entirely, but npm
only accepts OIDC tokens from GitHub-hosted runners. If the publish job moves off the
self-hosted `ci-standard` runner, configure a trusted publisher on npmjs.com for this
repository, workflow `publish.yml` and environment `npm-publish`, add
`id-token: write` to the `publish` job's permissions, drop `NODE_AUTH_TOKEN`, and
delete the token.
