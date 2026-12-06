# Changelog

## 1.0.0 (2026-12-06)

### Breaking changes

- First stable release of the platform. Phases 1 to 4 built the core: the Playwright framework (UI, API, visual, accessibility) on three engines, self-healing with an audit trail, run history and flaky detection, data and messaging suites against a real service, performance and k6, Kubernetes with tests as Jobs, Grafana, nine agents with labelled evals, the MCP server and web app, native Android through Appium, and the same pipeline on GitHub Actions, Azure DevOps and Jenkins. Phase 5 hardened it: mutation score 87% (gate 80%), a unit-coverage gate with a badge, flaky-test quarantine with its own non-blocking job and Allure category, CodeQL, Semgrep, gitleaks, dependency review, OWASP Dependency-Check and SonarCloud, a CycloneDX SBOM on every release, Changesets with a stable/beta/experimental label on every feature, and the platform's own testing pyramid (prompt and template snapshots, a zod contract per agent, adapters tested over real HTTP). The Linux Jenkinsfile was removed; Jenkins runs `infrastructure/jenkins/Jenkinsfile.windows`.
