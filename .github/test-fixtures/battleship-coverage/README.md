# Quiet Meridian authored coverage

From the repository root with Node 24:

```sh
npm ci --prefix .github/test-fixtures/battleship-coverage --ignore-scripts
npm exec --prefix .github/test-fixtures/battleship-coverage -- playwright install --only-shell chromium
npm run --prefix .github/test-fixtures/battleship-coverage report
```

The opt-in report combines the shipped Node rules tests and the browser test
page in headless Chromium over localhost. It measures both authored TypeScript
modules against temporary instrumentation without modifying production inputs.
The report is not run by the existing CI and sets no percentage threshold.
