# Official Playwright image: browsers and their system libraries are preinstalled.
# Keep this tag equal to @playwright/test in pnpm-workspace.yaml; CI warns when it lags
# (scripts/check-playwright-image.mjs). A lagging tag still works: see the browser install below.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /work
# pnpm pinned to the root package.json's devDependency, installed without lifecycle scripts.
RUN npm install -g --ignore-scripts pnpm@10.34.9

# Dependency layer first, so code changes do not reinstall packages. List every workspace package:
# a frozen install fails when a package the lockfile names is missing.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/ai-agents/package.json packages/ai-agents/
COPY packages/ai-engine/package.json packages/ai-engine/
COPY packages/api-framework/package.json packages/api-framework/
COPY packages/cli/package.json packages/cli/
COPY packages/contract-tests/package.json packages/contract-tests/
COPY packages/dashboard/package.json packages/dashboard/
COPY packages/data-framework/package.json packages/data-framework/
COPY packages/doc-compare/package.json packages/doc-compare/
COPY packages/examples/package.json packages/examples/
COPY packages/expect/package.json packages/expect/
COPY packages/integrations/package.json packages/integrations/
COPY packages/interview-learning/package.json packages/interview-learning/
COPY packages/langgraph-compare/package.json packages/langgraph-compare/
COPY packages/load-tests/package.json packages/load-tests/
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/mobile-framework/package.json packages/mobile-framework/
COPY packages/payments/package.json packages/payments/
COPY packages/playwright-framework/package.json packages/playwright-framework/
COPY packages/rag-engine/package.json packages/rag-engine/
COPY packages/reporting-engine/package.json packages/reporting-engine/
COPY packages/self-healing-engine/package.json packages/self-healing-engine/
COPY packages/shared/package.json packages/shared/
COPY packages/templates/package.json packages/templates/
COPY packages/test-data-engine/package.json packages/test-data-engine/
COPY packages/ux/package.json packages/ux/
COPY apps/documentation/package.json apps/documentation/
COPY apps/order-service/package.json apps/order-service/
COPY apps/web/package.json apps/web/
COPY apps/vscode-extension/package.json apps/vscode-extension/
RUN pnpm install --frozen-lockfile --ignore-scripts
# The image ships the browsers of its own tag. If @playwright/test is newer (a Dependabot update),
# this adds the matching ones; when the versions agree it does nothing.
RUN pnpm --filter @aiqa/playwright-framework exec playwright install chromium firefox webkit

COPY . .
ENV CI=true
# Root on purpose: this is the test runner, and CI mounts the result folders (allure-results,
# test-results) into it and hands them back afterwards; it is never deployed as a service.
# nosemgrep
CMD ["pnpm", "test"]
