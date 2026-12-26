import { describe, expect, it } from 'vitest';
import { DEFAULT_PRODUCTION_URL, getApiBaseUrl, getPublicAppUrl } from '../src/lib/appConfig';

describe('appConfig', () => {
  it('points default native server URL to Render deployment', () => {
    expect(DEFAULT_PRODUCTION_URL).toBe('https://budget-buddy-6b2y.onrender.com');
  });

  it('uses relative same-origin API paths on web when VITE_API_BASE_URL is unset', () => {
    expect(getApiBaseUrl()).toBe('');
    expect(typeof getPublicAppUrl()).toBe('string');
  });
});
