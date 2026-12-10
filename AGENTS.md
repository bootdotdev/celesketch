## Workflow

Make all changes as local commits on `main` and, when the developer approves the changes, push straight to `origin/main` to kick off a production deploy.

The repository is source available, so under no circumstances should anything sensitive or private be committed to the repo.

Pushing `main` deploys to production, so run `npm run typecheck` and `npm test` before pushing.
