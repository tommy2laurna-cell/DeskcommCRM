import { vi } from 'vitest';
vi.mock('@/lib/env', () => ({ env: { NODE_ENV: 'test' } }));
