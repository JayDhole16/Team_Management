import { describe, expect, it } from 'vitest';
import { validateServerUrl as validate } from './server-url';

const dev = { allowHttp: true };
const validateServerUrl = (raw: string) => validate(raw, dev);

describe('validateServerUrl', () => {
  it('accepts https and returns the bare origin', () => {
    expect(validateServerUrl('https://work.example.com/')).toBe('https://work.example.com');
    expect(validateServerUrl('https://work.example.com:8443/x')).toBe(
      'https://work.example.com:8443',
    );
  });

  it('allows plain http only for this computer or a private LAN address (development)', () => {
    expect(validateServerUrl('http://localhost:4000')).toBe('http://localhost:4000');
    expect(validateServerUrl('http://127.0.0.1:4000')).toBe('http://127.0.0.1:4000');
    expect(validateServerUrl('http://192.168.1.20:4000')).toBe('http://192.168.1.20:4000');
    expect(validateServerUrl('http://10.0.0.5:4000')).toBe('http://10.0.0.5:4000');
    expect(validateServerUrl('http://172.20.0.5:4000')).toBe('http://172.20.0.5:4000');
    for (const bad of ['http://work.example.com', 'http://8.8.8.8', 'http://172.32.0.1']) {
      expect(() => validateServerUrl(bad), bad).toThrow(/https/);
    }
  });

  it('never treats a host name that starts with 127. as this computer', () => {
    expect(() => validateServerUrl('http://127.evil.example')).toThrow(/https/);
  });

  it('a packaged build (no http allowed) needs https, even for localhost', () => {
    expect(validate('https://work.example.com', { allowHttp: false })).toBe(
      'https://work.example.com',
    );
    expect(() => validate('http://localhost:4000', { allowHttp: false })).toThrow(/https/);
    expect(() => validate('http://192.168.1.20:4000', { allowHttp: false })).toThrow(/https/);
  });

  it('refuses other schemes, logins in the URL and garbage', () => {
    expect(() => validateServerUrl('ftp://work.example.com')).toThrow();
    expect(() => validateServerUrl('https://user:pw@work.example.com')).toThrow(/login/);
    expect(() => validateServerUrl('not a url')).toThrow(/valid URL/);
  });
});
