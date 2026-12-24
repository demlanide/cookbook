import React from 'react';
import { Composition, Still } from 'remotion';
import { FPS, Preview, PREVIEW_FRAMES } from './Preview';
import { Shot } from './Shot';

const words = Array(10).fill(['', '']) as [string, string][];

export const Root: React.FC = () => (
  <>
    <Still id="shot" component={Shot} width={2853} height={2007} defaultProps={{ lang: 'en', n: 1, words, tags: ['', ''], kcal: 'kcal' }} />
    <Composition id="preview" component={Preview} width={1920} height={886} fps={FPS} durationInFrames={PREVIEW_FRAMES} defaultProps={{ lang: 'en', words, kcal: 'kcal', start: 0 }} />
  </>
);
