// Where the load goes, and which profile shapes it. Every value comes from the environment, set by
// `pnpm perf:load <profile>` (packages/load-tests/src/run.ts).
export const BASE = __ENV.ORDER_SERVICE_URL || 'http://localhost:8088';
export const PROFILE = __ENV.PROFILE || 'smoke';
export const AUTH_TOKEN_URL = __ENV.AUTH_TOKEN_URL || '';
export const GRPC_ADDR = __ENV.GRPC_ADDR || 'order-service:50051';
export const WS_BASE = BASE.replace(/^http/, 'ws');
