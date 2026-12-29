# ngx-runtime-i18n

Six npm packages in an Nx workspace. Core (`libs/runtime-i18n`) stays free of Angular.

## Checks

- One test file: `npx nx test runtime-i18n --testFile=icu.spec.ts`. The Nx project names differ from the npm names; `.github/workflows/release.yml` has the mapping.
- `npm run ci` builds and tests every package. CI also runs `npx nx run-many -t lint --all`, builds the demos and the docs site, and runs `npx nx e2e demo-ssr-e2e -- --project=chromium` and the same for `demo-e2e`.
- `demo-e2e` reuses whatever answers on port 4200, so another project's dev server there gets tested instead. `demo-ssr-e2e` has its own port, 4310, and tests the production build.
- `.npmrc` sets `legacy-peer-deps`. Keep it: CI installs the same way.

## Traps

- `testing/` and `cdk/` under `libs/runtime-i18n-angular` are secondary entry points. They import the main entry as `@ngx-runtime-i18n/angular`; a relative import into `../src` breaks the ng-packagr build.
- Conditional types on `I18nSchema` use `I18nSchema extends { translations: infer T }`. Indexing `I18nSchema['translations']` fails, because the interface is empty until an app augments it.
- `ng add` pins angular and core to the schematics package's own version, so a core or angular major needs a schematics major too.
- The root `package.json` ranges for `@ngx-runtime-i18n/*` have to accept the local versions, or npm installs the published packages in place of the workspace ones.

## Shipping

Push, merge, release and deploy without asking; the commands hold the checks.

- `main` takes changes only through pull requests. Merge with a normal merge once `Build & Test (libs)` is green.
- Packages: bump versions in a pull request, merge it, then run `npm run release`. It releases `origin/main`, not your checkout, once CI is green, and publishes each version npm lacks, core first, one tag at a time (GitHub starts no workflow when more than three tags arrive in one push). `npm run release -- --dry-run` prints the plan. After a failure, run it again: it reruns the failed workflow and continues.
- Docs site: `npm run deploy:site`, in the background because it takes several minutes. It ships `origin/main`, not your checkout: it waits for CI, tests and builds that commit in a temporary worktree, deploys, checks the live site, and rolls back if that fails. Merging does not deploy the site.
