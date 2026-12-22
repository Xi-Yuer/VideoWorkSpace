import React from 'react';
import { Composition, registerRoot, getInputProps } from 'remotion';
import { Quiz } from './components/Quiz';
import { fps, type Movie } from './timeline';

function Root() {
  const { movie } = getInputProps() as { movie: Movie };
  return (
    <Composition
      id="Challenge"
      component={Quiz}
      defaultProps={{ movie }}
      fps={fps}
      width={1080}
      height={1920}
      durationInFrames={movie.frames}
    />
  );
}
registerRoot(Root);
