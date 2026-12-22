// Astro and Starlight configuration for the documentation site: the base path, the sidebar and the
// GitHub link.
// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

// GitHub Pages serves the site under the repository name; locally it is at the root.
const base = process.env.DOCS_BASE ?? '/';
const REPO = 'https://github.com/logeshlodi/AI-QA-Platform';

export default defineConfig({
  site: process.env.DOCS_SITE ?? 'https://logeshlodi.github.io',
  base,
  integrations: [
    starlight({
      title: 'AI-QA Platform',
      description:
        'An enterprise Playwright and TypeScript platform with self-healing, AI agents and a learning path.',
      social: [{ icon: 'github', label: 'GitHub', href: REPO }],
      editLink: { baseUrl: `${REPO}/edit/main/docs/` },
      lastUpdated: false,
      // The default <head> plus the script that draws Mermaid diagrams (src/components/Head.astro).
      components: { Head: './src/components/Head.astro' },
      sidebar: [
        { label: 'Start here', link: '/' },
        {
          label: 'Set-up',
          items: [
            { label: 'Which guide do I need?', link: '/setup/' },
            { label: 'Installation', link: '/setup/installation/' },
            { label: 'Local set-up', link: '/setup/local/' },
            { label: 'Docker', link: '/setup/docker/' },
            { label: 'Kubernetes', link: '/setup/kubernetes/' },
            { label: 'CI/CD', link: '/setup/ci-cd/' },
            { label: 'Enterprise deployment', link: '/enterprise-deployment/' },
            { label: 'FAQ', link: '/faq/' },
          ],
        },
        { label: 'Learning path', items: [{ autogenerate: { directory: 'learning' } }] },
        {
          label: 'Architecture',
          items: [
            { label: 'Overview', link: '/architecture/' },
            { label: 'The framework', link: '/architecture/framework/' },
            { label: 'AI, agents and self-healing', link: '/architecture/ai-and-healing/' },
            { label: 'Reporting and observability', link: '/architecture/observability/' },
            { label: 'CI/CD and deployment', link: '/architecture/ci-cd/' },
            { label: 'Mobile', link: '/architecture/mobile/' },
            { label: 'Retrieval (RAG)', link: '/architecture/rag/' },
          ],
        },
        { label: 'Decisions (ADRs)', items: [{ autogenerate: { directory: 'adr' } }] },
        {
          label: 'Quality and security',
          items: [
            { label: 'Test strategy and plan', link: '/test-strategy/' },
            { label: 'Testing types', link: '/testing-types/' },
            { label: 'Enterprise readiness', link: '/enterprise-readiness/' },
            { label: 'Security and AI guardrails', link: '/security-and-guardrails/' },
            { label: 'Threat model', link: '/threat-model/' },
            { label: 'Testing pyramid (the platform)', link: '/testing-pyramid/' },
            { label: 'Secrets management', link: '/secrets/' },
            { label: 'Releasing', link: '/releasing/' },
            { label: 'Feature maturity', link: '/features/' },
          ],
        },
        {
          label: 'Guides',
          items: [
            { label: 'Demo scenarios', link: '/demo-scenarios/' },
            { label: 'Reports: Allure, hub, KPIs', link: '/reports/' },
            { label: 'Load testing', link: '/load-testing/' },
            { label: 'Tags and traceability', link: '/tags-and-traceability/' },
            { label: 'Fixture architecture', link: '/fixtures/' },
            { label: 'UX testing', link: '/ux-testing/' },
            { label: 'Walkthrough: a ten-minute demo', link: '/walkthrough/' },
            { label: 'Playwright cheat sheet', link: '/cheat-sheet/' },
            { label: 'From Selenium to Playwright', link: '/migration-from-selenium/' },
            { label: 'Playwright MCP', link: '/playwright-mcp/' },
            { label: 'AI engineering kit', link: '/ai-kit/' },
            { label: 'AI kit samples log', link: '/ai-kit/samples/' },
            { label: 'Troubleshooting', link: '/troubleshooting/' },
            { label: 'Lessons from CI', link: '/ci-lessons/' },
          ],
        },
        { label: 'Case study', link: '/case-study/' },
        { label: 'Coverage matrix', link: '/coverage-matrix/' },
        { label: 'Agents vs Playwright', link: '/agents-vs-playwright/' },
        { label: 'Capability audit', link: '/capability-audit/' },
        { label: 'Status', link: '/status/' },
      ],
    }),
  ],
});
