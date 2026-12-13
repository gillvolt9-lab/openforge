# Security policy

OpenForge is pre-release. Report vulnerabilities privately with GitHub's **Security → Report a vulnerability** button on this repository; do not open public issues for them.

In scope: path traversal/symlink escape, permission bypass, gateway authentication, credential leakage into logs or agents, renderer sandbox escape. Known gaps are listed in `docs/architecture/ARCHITECTURE.md` ("Known gaps").

Defaults: read-only grants, localhost-only HTTP, no credentials stored, audit log outside the project.

On Windows, `bridge.json` and `providers.json` rely on the user profile's permissions: POSIX mode 600 does not apply there.
