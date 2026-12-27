# CI (da attivare a mano)

La repo non include ancora il workflow GitHub Actions. Per attivarlo,
crea il file `.github/workflows/ci.yml` con questo contenuto (dalla
interfaccia GitHub: Actions → New workflow → set up a workflow yourself):

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run build --workspace apps/web
```
