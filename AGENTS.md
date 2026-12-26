# Git Workflow Preference: Autonomous Commit & Push

Whenever you finish editing repository files for a task and relevant verification checks (e.g., `npm run typecheck`, `npm run lint`, `npm test`) pass:

- Autonomously stage, commit with a concise descriptive message, and push the changes to the current remote branch without waiting for a separate prompt.
- Never commit secrets/credentials, never force-push, and do not push failing/broken changes—report the blocker instead.
- Include the commit hash and pushed branch/target in your final response.
