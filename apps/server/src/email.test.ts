import { describe, expect, it } from 'vitest';

import { signAws } from './email';

describe('AWS request signing', () => {
  // "get-vanilla" from AWS's Signature Version 4 test suite.
  it('matches the published example', () => {
    const h = signAws({
      method: 'GET',
      url: new URL('https://example.amazonaws.com/'),
      body: '',
      headers: {},
      region: 'us-east-1',
      service: 'service',
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      now: new Date('2015-08-30T12:36:00Z'),
    });
    expect(h['x-amz-date']).toBe('20150830T123600Z');
    expect(h.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
    );
  });
});
