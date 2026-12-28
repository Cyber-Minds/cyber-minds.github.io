# CodeQL scanning

The `Analyze (...)` checks come from GitHub's **default setup** for CodeQL code
quality. There is no workflow file or CodeQL config in this repo: a repository
admin manages it under **Settings**. GitHub picks the languages from what is on
`main`.

## Java

`Analyze (java-kotlin)` runs with build mode `none`: CodeQL reads the `.java`
files directly and nothing is compiled. The only Java here is the practice code
in `challenges/patch-sql-injection/`.

**We scan `challenges/` instead of excluding it.** It is the only Java in the
repo, so excluding it would leave the job with nothing to scan, and CodeQL
treats that as an error.

### "CodeQL could not process any code written in Java/Kotlin" (exit code 32)

The branch has no `.java` files. GitHub scans the PR's own branch, not the
result of merging it into `main`. Java first reached `main` in #268 (`c4c604c`,
2026-12-13), so a branch cut before that is asked for a Java scan and has no
Java to offer. This is what failed on #273 and #278.

Fix it by updating the branch, then pushing:

```bash
git fetch origin
git merge origin/main
```

Re-running the job does not help, because it scans the same commit again.

If all Java is ever removed from `main`, open branches can fail the same way
until they are updated or an admin drops Java from the default setup.

### Files that are not scanned

| File | Reason |
|---|---|
| `scripts/patch-challenge-fixes/patch-sql-injection/UserSearch.java.fixed` | Reference answer for the challenge. It declares the same class as the starter, `challenges/patch-sql-injection/UserSearch.java`. |

When two `.java` files declare the same class, CodeQL scans one, drops the
other and still passes. The `.fixed` suffix makes the choice explicit: the
starter is scanned and the answer is not. `scripts/patch-challenge-tests.js`
still compiles and tests the answer in CI.

`scripts/java-scan.test.js` fails if two `.java` files declare the same class,
so a file cannot be dropped silently. Add any new exclusion to the table above.
