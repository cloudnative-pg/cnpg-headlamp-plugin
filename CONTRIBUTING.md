# Contributing to CloudNativePG

Thank you for your interest in contributing! 💖

To ensure consistency across the project, all CloudNativePG repositories follow
a common set of guidelines regarding code of conduct, AI usage, and
contribution workflows.

Please review the [CloudNativePG Project contributing guidelines](https://github.com/cloudnative-pg/governance/blob/main/CONTRIBUTING.md)
before searching for issues, reporting bugs, or submitting a pull request.

## Development

### Requirements

**To develop this plugin:**

- [mise](https://mise.jdx.dev/) — manages the Node.js/npm versions used by this project
- A local [Headlamp](https://headlamp.dev/) installation to load the plugin into

Once packaged and distributed, the plugin only requires a [Headlamp](https://headlamp.dev/) installation to run — `mise` is a development-time dependency only.

### Installation (local Headlamp)

From the repo root:

```bash
mise exec -- npm install
mise exec -- npm start
```

`npm start` builds the plugin in watch mode; load it into your running Headlamp instance to see it, and changes will rebuild automatically as you edit.

### Live-load smoke check

A green `tsc` / `lint` / `build` doesn't prove the plugin actually loads in Headlamp — a value imported from a path that isn't externalized at runtime resolves to `undefined` and throws on load, and a wrong `sidebar:` reference on a route fails silently instead of throwing. `scripts/cdp-verify.mjs` catches both by driving a running Headlamp over the Chrome DevTools Protocol.

This requires a local clone of the [Headlamp](https://github.com/headlamp-k8s/headlamp) repo (to run Headlamp itself with the DevTools port open), in addition to this plugin's checkout. Both use `mise` and require Node 26.

```bash
# in this repo
mise exec node@26 -- npm start                      # watch build, deploys into Headlamp

# in the Headlamp checkout
mise exec node@26 -- npm run install:all           # first-time setup only
mise exec node@26 -- npm run start:with-app:debug   # backend :4466, vite :3000, Electron :9222

# back in this repo
mise exec node@26 -- node scripts/cdp-verify.mjs [cluster-name]   # default: kind-headlamp-test, or set HEADLAMP_CLUSTER
```

The script exits non-zero if this plugin fails to load or a route renders nothing.

### Unstable testing image

For development, e2e, and kind-based **pre-release testing only**, pushes to `main`
publish `ghcr.io/cloudnative-pg/cnpg-headlamp-plugin-testing:main` for AMD64 and ARM64.
This moving tag is unstable, may lag behind `main` while builds complete, and is
**not suitable for production**. It does not update release tags or `latest`.

Pull the image and identify its source commit using the OCI revision label:

```sh
IMAGE=ghcr.io/cloudnative-pg/cnpg-headlamp-plugin-testing:main
docker pull "$IMAGE"
docker image inspect "$IMAGE" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}'
```

To reproduce a test with the same build, obtain its immutable digest reference:

```sh
docker image inspect "$IMAGE" --format '{{ index .RepoDigests 0 }}'
```

Use the returned `ghcr.io/cloudnative-pg/cnpg-headlamp-plugin@sha256:…` reference
instead of the moving tag. The publishing workflow's job summary also records
the revision and digest.

To use the testing image with the example deployment, change the image of the
`fetch-plugins` **initContainer** to the testing reference. When using the moving
tag, set `imagePullPolicy: Always` on that initContainer (a non-`latest` tag
otherwise defaults to `IfNotPresent`). After a new build is published, run
`kubectl rollout restart deployment/headlamp-with-cnpg` in your deployment's
namespace to recreate the Pods and fetch the new plugin image. The checked-in
example remains pinned to a release.

For a kind cluster using explicitly loaded local images instead of registry pulls,
re-run `docker pull "$IMAGE"` and `kind load docker-image "$IMAGE" --name <cluster>`
for each new build, then restart the deployment. Use `imagePullPolicy: IfNotPresent`
for that locally loaded image rather than `Always`, which would pull from the registry.
