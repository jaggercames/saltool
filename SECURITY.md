# Security Policy

## Supported versions

Saltool is in pre-release development (below 1.0). Security fixes are released
only for the **latest published version** of `@saltool/core` and
`@saltool/typeorm`; older versions are not patched. Upgrade to receive fixes.

| Version | Security fixes |
| --- | --- |
| 0.1.1 (latest) | Yes |
| 0.1.0 | No: upgrade to 0.1.1, which fixes the issues listed in the [changelog](CHANGELOG.md) |
| 0.0.0 (never published) | No |

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report vulnerabilities privately through GitHub's
**[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)**
("Security" tab → "Report a vulnerability"). Include:

- a description of the issue and its impact;
- steps to reproduce it, ideally a failing test;
- the affected version or commit.

You can expect an acknowledgment within a few days. Once the issue is confirmed
and fixed, you will be credited in the release notes unless you prefer otherwise.
