# AI usage
ChatGPT generated the initial project structure and source code from the provided challenge brief, including UI, API, database schema, CRDT sync, worker and tests. ChatGPT also assisted with debugging and documentation. Gemini is used by the product at runtime for three facilitator tools; it is not used as a substitute for the application's CRDT or database.

Do not claim all code was independently handwritten. Before submission, the candidate should review, run, modify where needed, and understand every submitted file. Add a dated log of your own reviews, tests, changes, prompts and deployment actions. The hiring challenge allows AI tools but requires personal understanding.

## Walkthrough study questions
1. Why nested Y.Map rather than replacing one object JSON blob?
2. What happens if two clients edit different fields or the same field?
3. How does Yjs reconnect using state vectors? Why IndexedDB?
4. How do REST and browser edits use exactly the same room?
5. How does the server prevent viewer/commenter WebSocket edits?
6. Why persist updates and snapshots? How is compaction transactional?
7. Why can't an old snapshot simply be applied to roll back changes?
8. Why does the AI worker use a job queue instead of blocking a request?
9. Why does AI result application use the client's local undo origin?
10. What isn't finished or verified, and what would you improve next?
