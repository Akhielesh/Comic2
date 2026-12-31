import { describe, expect, it } from 'vitest';
import { routeUsesProviderKeys } from './providerKeyRoutes';

describe('routeUsesProviderKeys', () => {
  it('names the routes that call a provider with the caller’s key', () => {
    for (const path of [
      '/api/assistant/chat',
      '/api/chat',
      '/api/chat/stream',
      '/api/chat/swarm',
      '/api/chat/title',
      '/api/chat/memory',
      '/api/chat/memory/import',
      '/api/text/story-draft',
      '/api/image/openrouter',
      '/api/image/standalone/route?model=x',
      '/api/vision/analyze-style',
      '/api/comic/projects/p1/stream',
      '/api/comic/projects/p1/sarvam-line',
      '/api/keys/validate',
      '/api/keys/balance',
      '/api/models/catalog?modality=image',
      '/api/models/verify',
      '/api/recipes/run',
      '/api/recipes/distill',
      '/api/ventures/intake'
    ]) {
      expect(routeUsesProviderKeys(path), path).toBe(true);
    }
  });

  it('leaves out telemetry, analytics, feedback and every other non-AI call', () => {
    for (const path of [
      '/api/telemetry/events',
      '/api/telemetry/feedback',
      '/api/telemetry/reports',
      '/api/admin/analytics',
      '/api/account/settings',
      '/api/account/byok',
      '/api/billing/estimate',
      '/api/usage/providers',
      '/api/shares',
      '/api/connectors/connections',
      '/api/newsletter/subscribe',
      '/api/contact',
      '/api/system/status',
      '/api/models/bench-scores',
      '/api/models/popularity',
      '/api/recipes',
      '/api/recipes/validate',
      '/api/ventures',
      '/api/invites/redeem',
      '/api/learn/sql'
    ]) {
      expect(routeUsesProviderKeys(path), path).toBe(false);
    }
  });

  it('leaves out the studio paths that never call a model', () => {
    for (const path of [
      '/api/chat/unfurl?url=x',
      '/api/chat/read-url',
      '/api/chat/tool-refresh',
      '/api/chat/memory/list',
      '/api/chat/memory/prefs',
      '/api/chat/memory/all',
      '/api/chat/memory/m1',
      '/api/chat/models/health',
      '/api/chat/trip-ways',
      '/api/chat/turns/abc/resume',
      '/api/chat/turns/abc/stop',
      '/api/comic/public/library',
      '/api/comic/admin/library',
      '/api/comic/oembed'
    ]) {
      expect(routeUsesProviderKeys(path), path).toBe(false);
    }
  });

  it('matches whole path segments only', () => {
    expect(routeUsesProviderKeys('/api/chatter')).toBe(false);
    expect(routeUsesProviderKeys('/api/texts')).toBe(false);
    expect(routeUsesProviderKeys('/api/models/catalogue')).toBe(false);
    expect(routeUsesProviderKeys('/api/comic/publicity')).toBe(true);
  });

  it('judges a path by where it really goes', () => {
    expect(routeUsesProviderKeys('/api/chat/../telemetry/events')).toBe(false);
    expect(routeUsesProviderKeys('/api/chat/%2e%2e/telemetry/events')).toBe(false);
    expect(routeUsesProviderKeys('/api/telemetry/../chat/stream')).toBe(true);
    expect(routeUsesProviderKeys('/api/chat/stream#x')).toBe(true);
  });

  it('never matches something that is not an API path', () => {
    for (const path of ['', 'api/chat', 'https://elsewhere.example/api/chat', '//elsewhere.example/api/chat', '/\\elsewhere.example/api/chat', '/api', '/apichat']) {
      expect(routeUsesProviderKeys(path), path).toBe(false);
    }
    expect(routeUsesProviderKeys(undefined as unknown as string)).toBe(false);
  });
});
