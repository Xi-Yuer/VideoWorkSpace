import React from 'react'
import {Composition,registerRoot} from 'remotion'
import {Film} from './film.jsx'
import {fps} from './model.js'
const Root=()=> <Composition id="History" component={Film} width={1920} height={1080} fps={fps}
  durationInFrames={fps} defaultProps={{movie:{frames:fps,clips:[]},origin:''}}
  calculateMetadata={({props})=>({durationInFrames:props.movie.frames})}/>
registerRoot(Root)
