import { describe, expect, it } from 'vitest';

import texts from './email-texts.json';
import { signInEmail } from './email';
import { languageNote } from './languages';

describe('languages', () => {
  it('writes the sign-in email in the app’s language, English when it doesn’t know it', () => {
    expect(signInEmail('123456')).toEqual({
      subject: '123456 is your Dinner Shelf code',
      text: 'Your Dinner Shelf sign-in code is 123456.\n\nIt works for 10 minutes. If you didn’t ask for it, ignore this email.',
    });
    expect(signInEmail('123456', 'xx')).toEqual(signInEmail('123456'));
  });

  it('has the code and the minutes in every language', () => {
    for (const lang of Object.keys(texts)) {
      const { subject, text } = signInEmail('123456', lang);
      expect(subject, lang).toContain('123456');
      expect(text, lang).toContain('123456');
      expect(text, lang).toContain('10');
      expect(subject + text, lang).not.toMatch(/[{}]/);
    }
  });

  it('names the language for the model', () => {
    expect(languageNote('uk')).toContain('Ukrainian');
    expect(languageNote(null)).toBe('');
  });
});
