"""Build phase-aligned PCM loops from mono float32 recordings, see README."""
from pathlib import Path
import sys, wave
import numpy as np

rate=44100
root=Path(sys.argv[1])
def make(name, clip, knots, rpm, sr=44100):
    raw=np.fromfile(root/f'{clip}.mp3.{sr}',dtype='<f4')
    times,freq=np.array(knots).T
    x=np.arange(round(times[0]*sr),round(times[-1]*sr))
    recording=raw[x].astype(float)
    approx=np.cumsum(np.interp(x/sr,times,freq))/sr
    # take the acceleration out of the clip so the crank can set the pitch
    residual=recording*np.exp(-2j*np.pi*approx)
    hz=np.fft.fftfreq(len(x),1/sr)
    def smooth(v,bw):
        return np.fft.ifft(np.fft.fft(v)*np.exp(-.5*(hz/bw)**2))
    phase=approx+np.unwrap(np.angle(smooth(residual,2.8)))/(2*np.pi)
    if np.any(np.diff(phase)<=0):raise ValueError('lost engine order')
    # one firing every 120 degrees. save a full six firings for the fade
    start=np.ceil(phase[0])+3
    cycles=int((phase[-1]-start-3)//6)*6
    n=round(rate*20/rpm)
    out=np.interp(start+np.arange(cycles*n)/n,phase,recording)
    size=n*6
    fade=(1-np.cos(np.linspace(0,np.pi,size)))/2
    out[-size:]=out[-size:]*(1-fade)+out[:size]*fade
    out=out[size:]
    f=np.fft.rfftfreq(len(out),1/rate)
    eq=(1-np.exp(-(f/26)**4))*(1+.45*np.minimum(f/250,1))
    out=np.fft.irfft(np.fft.rfft(out)*eq,n=len(out))
    out=np.tanh(out*.202/np.std(out))
    with wave.open(f'public/audio/{name}.wav','wb') as file:
        file.setparams((1,2,rate,0,'NONE','NONE'))
        file.writeframes((out*32760).astype('<i2').tobytes())
    print(name,n,len(out)/rate)
make('idle',418436,[(.35,30),(5.55,30)],600)
make('diesel',454420,[(29,40),(34,40)],800,48000)
make('pull',660516,[(84,55),(84.75,58.5),(85.5,63.4),(86.15,67)],1170)
make('mid',660516,[(91,66),(91.8,67.5),(93,69),(94,70),(96,72),(97,73)],1400)
make('load',660516,[(98.2,75),(99.2,77),(101,79.5),(102.4,80.5),(104.7,81.2)],1600)
make('high',660516,[(80.18,104),(81.3,109),(81.9,110),(82.62,108)],2150)
make('tailpipe',831721,[(5.52,77),(5.9,81),(6.25,86),(6.53,92)],1680)
make('coast',660516,[(13.8,66),(16,66),(17.6,65.6),(19,64)],1300)
