# Contributing

Thank you for your interest in contributing to **@ngx-runtime-i18n**!

## Local Setup

1. Clone and install dependencies:

   ```bash
   git clone https://github.com/AshwinSathian/ngx-runtime-i18n.git
   cd ngx-runtime-i18n
   npm ci
   ```

2. Verify builds and tests before committing:

   ```bash
   npx nx run-many -t build -p=runtime-i18n,runtime-i18n-angular,runtime-i18n-primeng,runtime-i18n-material,runtime-i18n-schematics --configuration=production
   npx nx run-many -t test -p=runtime-i18n,runtime-i18n-angular,runtime-i18n-primeng,runtime-i18n-material,runtime-i18n-schematics
   npx nx test cli
   ```

   This mirrors what CI (`.github/workflows/ci.yml`) runs on every push and pull request.

3. Test the demos:

   ```bash
   npx nx serve demo        # CSR demo → http://localhost:4200
   npx nx serve demo-ssr    # SSR demo → http://localhost:4000
   ```

   Before running, ensure you have language catalogs in:

   - `apps/demo/src/public/i18n/{en,hi,de}.json`
   - `apps/demo-ssr/src/public/i18n/{en,hi,de}.json`

4. Run formatting and lint checks before committing:
   ```bash
   npx nx format:write
   npx nx lint
   ```

---

## Coding Guidelines

- Keep **core** (`@ngx-runtime-i18n/core`) framework-agnostic.
- Keep **Angular wrapper** lean and aligned with current Angular APIs (signals, SSR-safe).
- Avoid magic or implicit behaviors.
- Use explicit TypeScript types for public APIs.
- Write minimal, readable code with clear naming.

---

## Commit Messages

Follow **Conventional Commits**:

```
feat: add new feature
fix: correct a bug
docs: update documentation
chore: update build tooling
```

---

## Release Workflow

Each of the six publishable packages (`@ngx-runtime-i18n/core`, `/angular`, `/material`,
`/primeng`, `/schematics`, `@ngx-runtime-i18n/cli`) is released independently, triggered by
pushing a package-scoped tag. `.github/workflows/release.yml` parses the tag to determine
which package to build and publish.

### One-time setup: npm Trusted Publisher (required before the first release)

Publishing uses npm's [Trusted Publishing](https://docs.npmjs.com/trusted-publishers) via
OIDC — GitHub Actions mints a short-lived credential for each run, so **no `NPM_TOKEN`
secret is needed or used**. Before the first tag-triggered release, an npm org owner must
register this workflow as a trusted publisher **for each of the six packages** at
https://www.npmjs.com/package/\<package-name\>/access (Trusted Publisher tab):

| Setting            | Value                          |
| ------------------- | ------------------------------ |
| CI/CD provider      | GitHub Actions                 |
| Organization or user| `AshwinSathian`                 |
| Repository           | `ngx-runtime-i18n`             |
| Workflow filename     | `release.yml`                |
| Environment          | (leave blank — none is used)  |

This must be repeated once per package. No further action is needed after that — every
subsequent release from this workflow authenticates automatically via OIDC, and npm
generates a [provenance attestation](https://docs.npmjs.com/generating-provenance-statements)
for each publish automatically.

### Publishing a release

1. In a pull request, bump the version of each package you are releasing and update `CHANGELOG.md`. Run this in the
   package's folder, for example `libs/runtime-i18n` for core or `tools/cli` for the CLI:

   ```bash
   npm version patch|minor|major --no-git-tag-version
   ```

2. Merge the pull request once CI is green, then release. The command reads `origin/main`, so it
   does not matter what you have checked out:

   ```bash
   npm run release -- --dry-run   # prints what would be published
   npm run release
   ```

`npm run release` (`tools/release.mjs`) waits for CI on that commit, then publishes every package whose version is not on
npm yet: core first, then angular, then material, primeng, schematics and the CLI. It pushes one tag at a time and
waits until npm serves that version before the next, because angular needs its core on npm, and because GitHub starts no
workflow at all when more than three tags arrive in one push. If a package fails, the ones after it are not published.
Run the command again to continue: a tag that is already pushed is not pushed twice, its failed jobs are run again. When
the cause is in the code, that fails again too, so fix it and release a new version.

Each tag has the form `<package-name>@<version>`. `release.yml` refuses a tag that is not on `main` or does not match
the version in that package's `package.json`, tests and builds the package in a job without publish rights, and
publishes the result from a second job.

---

## License

MIT
