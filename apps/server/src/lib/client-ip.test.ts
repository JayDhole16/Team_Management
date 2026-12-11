import { describe, expect, it } from 'vitest';
import { clientIp } from './client-ip';

const req = (headers: Record<string, string | string[] | undefined>) => ({
  ip: '172.18.0.3',
  headers,
});

describe('clientIp', () => {
  it('uses the socket address when no header is configured', () => {
    expect(clientIp(req({ 'cf-connecting-ip': '203.0.113.7' }), undefined)).toBe('172.18.0.3');
  });

  it('reads the configured header (IPv4 and IPv6)', () => {
    expect(clientIp(req({ 'cf-connecting-ip': '203.0.113.7' }), 'cf-connecting-ip')).toBe(
      '203.0.113.7',
    );
    expect(clientIp(req({ 'cf-connecting-ip': ' 2001:db8::1 ' }), 'cf-connecting-ip')).toBe(
      '2001:db8::1',
    );
  });

  it('falls back when the header is missing, repeated or not an IP', () => {
    expect(clientIp(req({}), 'cf-connecting-ip')).toBe('172.18.0.3');
    expect(clientIp(req({ 'cf-connecting-ip': ['1.1.1.1', '2.2.2.2'] }), 'cf-connecting-ip')).toBe(
      '172.18.0.3',
    );
    expect(clientIp(req({ 'cf-connecting-ip': '1.1.1.1, 2.2.2.2' }), 'cf-connecting-ip')).toBe(
      '172.18.0.3',
    );
    expect(clientIp(req({ 'cf-connecting-ip': 'evil' }), 'cf-connecting-ip')).toBe('172.18.0.3');
  });
});
