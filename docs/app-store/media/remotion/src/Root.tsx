import React from 'react';
import { Composition, Still } from 'remotion';
import { FPS, Motion, MOTION_FRAMES } from './Motion';
import { PHONE_FRAMES, PhoneMotion } from './PhoneMotion';
import { PhoneShot } from './PhoneShot';
import { Header, Search } from './Placement';
import { Shot } from './Shot';

const words = Array(10).fill(['', '']) as [string, string][];

export const Root: React.FC = () => (
  <>
    <Still id="shot" component={Shot} width={2853} height={2007} defaultProps={{ lang: 'en', n: 1, words, tags: ['', ''], kcal: 'kcal' }} />
    <Still id="shot-iphone" component={PhoneShot} width={1206} height={2622} defaultProps={{ lang: 'en', n: 1, words, tags: ['', ''], kcal: 'kcal' }} />
    <Still id="header" component={Header} width={3840} height={1646} defaultProps={{ lang: 'en', words, tags: ['', ''], kcal: 'kcal' }} />
    <Still id="search" component={Search} width={3840} height={2560} defaultProps={{ lang: 'en', words, tags: ['', ''], kcal: 'kcal' }} />
    <Composition
      id="preview"
      component={Motion}
      width={1920}
      height={886}
      fps={FPS}
      durationInFrames={MOTION_FRAMES}
      defaultProps={{ lang: 'en', m: require('../strings/en.json').motion, tags: ['', ''], kcal: 'kcal', start: 4 }}
    />
    <Composition
      id="preview-iphone"
      component={PhoneMotion}
      width={886}
      height={1920}
      fps={FPS}
      durationInFrames={PHONE_FRAMES}
      defaultProps={{ lang: 'en', m: require('../strings/en.json').motion, tags: ['', ''], kcal: 'kcal', start: 4 }}
    />
  </>
);
