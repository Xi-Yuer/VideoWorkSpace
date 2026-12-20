import { AbsoluteFill, Composition, registerRoot } from 'remotion';
import { Quiz } from './components/Quiz';
import { fps, type Movie } from './timeline';

type Props = { movie: Movie | null };

function Challenge({ movie }: Props) {
  return movie ? <Quiz movie={movie} /> : (
    <AbsoluteFill style={{
      background: '#f5ead2', color: '#203f3e', alignItems: 'center', justifyContent: 'center',
      fontFamily: 'serif', fontSize: 64,
    }}>看图猜成语</AbsoluteFill>
  );
}

function Root() {
  return (
    <Composition
      id="Challenge"
      component={Challenge}
      defaultProps={{ movie: null }}
      calculateMetadata={({ props }) => ({ durationInFrames: props.movie?.frames ?? 1 })}
      fps={fps}
      width={1080}
      height={1920}
      durationInFrames={1}
    />
  );
}

registerRoot(Root);
