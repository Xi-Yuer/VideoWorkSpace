"""Offline mix of the three Sound stems. Levels here are amplitude, before loudness mastering."""
from scipy.io.wavfile import read,write
from scipy.signal import butter,sosfilt
from scipy.ndimage import gaussian_filter1d
import numpy as np
import subprocess
R=48000
def stem(name):
    rate,v=read('assets/sound/'+name+'.wav')
    if rate!=R: raise ValueError(rate)
    return v.astype(float)/32768
def envelope(src,tar,ratio,cap):
    e=np.sqrt((src.reshape(-1,480,2)**2).mean((1,2)))
    a=np.clip((tar/(gaussian_filter1d(e,35)+1e-6))**ratio,.47,cap)
    return np.interp(np.arange(len(src)),np.arange(len(a))*480,a)[:,None]
def ramp(t,pairs):
    return np.interp(t,*zip(*pairs))[:,None]
v=stem("voice")
t=np.arange(len(v))/R
v=sosfilt(butter(2,75,'highpass',fs=R,output='sos'),v,axis=0)
v*=envelope(v,.079,.55,1.68)
music=stem('score')
music*=envelope(music,.04,.70,5.8)
music*=ramp(t,[(0,0),(.3,1.25),(2,1),(4,1.25),(7.6,1),(8.2,1.9),(11.4,1.5),(11.75,1),(14,1.05),(16.8,.87),(17.8,1.35),(19.6,1.33),(20,.84),(22,1.08),(25,1.25),(27,1.07),(31,.94),(34,.93),(36,.62),(38.6,.72),(40.8,1.15),(43,.58),(43.5,0),(43.94,0),(44,1.5),(44.58,.78),(46.26,.77),(46.7,1.43),(48.2,1),(50,1.05),(53,1.1),(58,0)])
out=v*1.55+music
fx=stem('foley')
def add(buf,start,stop,at,level,fadein=.012,fadeout=.12,pan=0):
    a=buf[round(start*R):round(stop*R)].copy()
    s=np.arange(len(a))/R
    a*=ramp(s,[(0,0),(fadein,1),(s[-1]-fadeout,1),(s[-1],0)])
    a*=level/max(abs(a).max(),1e-5)
    a*=np.array([1-max(pan,0),1+min(pan,0)])
    i=round(at*R)
    out[i:i+len(a)] += a
add(fx,0,2.2,0,.32)
for time,pan in [(.2,.2),(4.32,-.25),(23.64,-.38),(26,.37),(27.8,-.32),(29.67,.32),(31.42,-.3),(33.25,.32)]:
    add(fx,3,5.6,time,.11,pan=pan)
for time in [10.56,13.35,19.18,36.9,43.46,51.18]:
    add(fx,6,8.87,time,.093,fadeout=.55)
for time in (13.8,18.36,22.92):
    add(fx,24,29,time,.021,.32,.35,-.22)
add(fx,8.9,14.5,43.88,.52)
add(fx,15,23,43.11,.29,.04,.8,.18)
add(fx,17.7,21.94,45.28,.155,.12,.5,-.35)
add(fx,29,30.9,55.56,.22)
# Reprise of the solo introduction under the last lines.
add(stem('score'),.1,7.25,51.65,.137,1.8,1.5)
# Short dry countdown knocks and reveal chimes, tuned independently of the score.
rng=np.random.default_rng(26)
def tick(at,freq,level,tail,pan=0):
    s=np.arange(round(R*tail))/R
    x=np.sin(s*freq*6.28318)*np.exp(-6*s/tail)
    x+=.29*np.sin(s*freq*6.28318*2.71)*np.exp(-14*s/tail)
    x+=.15*rng.normal(size=len(s))*np.exp(-240*s)
    add(np.column_stack([x,x]),0,tail,at,level,.003,.035,pan)
for a in (7.9,8.9,9.9,17.45,18.45): tick(a,685,.15,.34)
for a in (11.48,19.55): tick(a,1318,.108,1.4)
for i in range(3):
    tick(41+i,84,.23,.75)
    tick(41+i,530,.09,.36)
out*=ramp(t,[(0,0),(.012,1),(58,1),(58.96,0)])
write('local/premix.wav',R,np.tanh(out*1.42).astype(np.float32))
subprocess.run(['ffmpeg','-y','-loglevel','error','-i','local/premix.wav','-af','loudnorm=I=-15:LRA=9:TP=-1.5','-ar','48000','local/mix.wav'],check=True)
