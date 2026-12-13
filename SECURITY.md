# Security Policy

## EU Cyber Resilience Act (CRA)

CRA stewardship: This project is supported under the Linux Foundation CRA
stewardship framework, as described at https://www.linuxfoundation.org/security.
Security vulnerabilities should be reported through the mechanisms described
below, which we will coordinate with our CRA steward. For actively exploited
vulnerabilities and severe incidents that may require CRA escalation, please
use the project's emergency security reporting mechanisms as appropriate.

## Supported Versions

Only the latest release of the plugin receives security fixes. Please upgrade
before reporting a problem seen on an older one.

## Reporting a Vulnerability

**Please do not report vulnerabilities through public issues, discussions,
pull requests or Slack.** Use GitHub's
[private vulnerability reporting form](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/security/advisories/new)
and include the plugin and Headlamp versions, a description of the impact, and
steps to reproduce.

## Scope

This policy covers the plugin's code, its release archive and its container
image. Report problems in Headlamp, CloudNativePG, the Barman Cloud plugin or
Klio to those projects.

The plugin acts with the Kubernetes permissions of the Headlamp user, and the
API server enforces them. A button left enabled for someone who lacks the
permission is an ordinary bug, not a vulnerability.

## Response Timeframes

These are targets for a volunteer-maintained project. We will tell the reporter
if we expect to miss one.

- **Acknowledgement:** within 10 business days of the report.
- **Initial assessment:** within 4 weeks.
- **Closure:** within 6 months, with a fixed release and a GitHub security
  advisory.

Details stay private until a fix is available. The reporter is credited unless
they prefer otherwise.
