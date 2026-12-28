# Git Workflow Preference: Autonomous Commit & Push

Whenever you finish editing repository files for a task and relevant verification checks (e.g., `npm run typecheck`, `npm run lint`, `npm test`) pass:

- Autonomously stage, commit with a concise descriptive message, and push the changes to the current remote branch without waiting for a separate prompt.
- Run `npm run ios:bump` before pushing so the local iOS build number (`Fitpingi` & `ExpoWidgetsTarget`) stays incremented for the next Xcode Archive/TestFlight upload.
- Never commit secrets/credentials, never force-push, and do not push failing/broken changes—report the blocker instead.
- Include the commit hash, pushed branch/target, and new iOS build number in your final response.
