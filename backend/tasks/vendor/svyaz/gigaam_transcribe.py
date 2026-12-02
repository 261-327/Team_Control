"""Local GigaAM transcript worker. Checkpoints and phrases travel in one JSON record."""
import json,os,sys,time
os.environ['HF_HUB_OFFLINE']='1'
THREADS=1 if os.environ.get('SVYAZ_LOW_MEMORY')=='1' else 4
os.environ['OMP_NUM_THREADS']=str(THREADS)
RATE=16000
CORE=90*RATE
LOOKAHEAD=20*RATE
ENGINE='gigaam_v3'

def emit(value):
 print(json.dumps(value,ensure_ascii=True),flush=True)

def plan_regions(regions,total,final=False):
 """Choose a checkpoint in silence, before any detected speech that crosses the target."""
 if final:return total,regions
 cut=min(CORE,total)
 for region in regions:
  if region['start']<cut<region['end']:
   cut=region['start'];break
 if cut<=0:raise ValueError('Не удалось безопасно разделить длинный участок речи')
 return cut,[r for r in regions if r['end']<=cut]

def token_words(text,tokens,timestamps,begin,end):
 """Approximate word intervals from transducer emissions, never confidence scores."""
 import re,math
 if not tokens or len(tokens)!=len(timestamps):return []
 parts=[]
 for token,timestamp in zip(tokens,timestamps):
  if not isinstance(token,str) or not math.isfinite(float(timestamp)):return []
  if token[:1].isspace() or not parts:parts.append([token,float(timestamp)])
  else:parts[-1][0]+=token
 if re.sub(r'\s+','', ''.join(p[0] for p in parts))!=re.sub(r'\s+','',text):return []
 starts=[max(begin,min(end,begin+max(0,t-.12))) for _,t in parts]
 if any(starts[i]<starts[i-1] for i in range(1,len(starts))):return []
 words=[]
 for i,(word,_) in enumerate(parts):
  start=starts[i];stop=starts[i+1] if i+1<len(starts) else end
  if stop<=start:return []
  words.append(dict(word=word,start=round(start,3),end=round(stop,3),timing_estimated=True))
 return words

def main():
 import av,numpy as np,sherpa_onnx,bisect
 from faster_whisper.vad import VadOptions,get_speech_timestamps
 path,model_path,_,resume=sys.argv[1:5];resume=float(resume)
 if not np.isfinite(resume) or resume<0:raise ValueError('Неверная позиция продолжения')
 started=time.monotonic();prefix='gigaam_v3_e2e_rnnt_'
 from pathlib import Path
 p=Path(model_path)
 with av.open(path) as source:
  if not source.streams.audio:raise ValueError('В файле нет звуковой дорожки')
  stream=source.streams.audio[0]
  duration=float(source.duration/av.time_base) if source.duration else float(stream.duration*stream.time_base) if stream.duration else 0
  if duration>10802:raise ValueError('Первая версия поддерживает записи до 3 часов')
  emit(dict(type='info',duration=duration,engine=ENGINE))
  model=sherpa_onnx.OfflineRecognizer.from_transducer(encoder=str(p/(prefix+'encoder_int8.onnx')),decoder=str(p/(prefix+'decoder.onnx')),joiner=str(p/(prefix+'joint.onnx')),tokens=str(p/(prefix+'tokens.txt')),num_threads=THREADS,sample_rate=RATE,feature_dim=80,decoding_method='greedy_search',model_type='nemo_transducer')
  options=VadOptions(threshold=.35,min_speech_duration_ms=0,max_speech_duration_s=18,min_silence_duration_ms=650,speech_pad_ms=200)
  resampler=av.AudioResampler(format='s16',layout='mono',rate=RATE)
  buffer=np.empty(0,dtype=np.int16);pieces=[];count=0;offset=int(round(resume*RATE));skip=offset
  decoded=0;anchor_samples=[];anchor_times=[]
  preview_pending=True
  def append_frame(frame):
   nonlocal decoded,skip,count
   data=frame.to_ndarray().reshape(-1);frame_index=decoded;decoded+=len(data)
   taken=min(skip,len(data));skip-=taken;data=data[taken:]
   if not len(data):return
   if frame.pts is not None:
    frame_time=float(frame.pts*frame.time_base)+taken/RATE
    if not anchor_times or frame_time>=anchor_times[-1]:
     anchor_samples.append(frame_index+taken);anchor_times.append(frame_time)
   pieces.append(data.copy());count+=len(data)
  def media_time(sample):
   if not anchor_samples:return sample/RATE
   index=bisect.bisect_right(anchor_samples,sample)-1
   if index<0:return anchor_times[0]+(sample-anchor_samples[0])/RATE
   if index+1<len(anchor_samples):
    x0,x1=anchor_samples[index:index+2];t0,t1=anchor_times[index:index+2]
    return t0+(sample-x0)*(t1-t0)/(x1-x0)
   return anchor_times[index]+(sample-anchor_samples[index])/RATE
  def process(final=False):
   nonlocal buffer,offset,anchor_samples,anchor_times,preview_pending
   if not len(buffer):return
   audio=buffer.astype(np.float32)/32768
   regions=get_speech_timestamps(audio,options,sampling_rate=RATE)
   cut,selected=plan_regions(regions,len(buffer),final)
   rows=[]
   for region in selected:
    start,end=int(region['start']),int(region['end'])
    if end<=start:continue
    s=model.create_stream();s.accept_waveform(RATE,audio[start:end]);model.decode_stream(s)
    result=s.result;text=result.text.strip()
    if not text:continue
    begin=max(0,media_time(offset+start));finish=media_time(offset+end)
    if duration>0:finish=min(duration,finish)
    if finish<=begin:continue
    words=token_words(text,result.tokens,result.timestamps,begin,finish)
    rows.append(dict(start=round(begin,3),end=round(finish,3),text=text,
      words=words,asr_review=True,timing_estimated=True))
    # Show finished phrases while decoding the first batch. Only a complete batch advances the resume cursor.
    if preview_pending and len(rows) in (1,3):emit(dict(type='preview',engine=ENGINE,segments=rows))
   if rows:preview_pending=False
   offset+=cut;buffer=buffer[cut:].copy()
   media_processed=max(0,min(duration,media_time(offset))) if duration else max(0,media_time(offset))
   keep=max(0,bisect.bisect_right(anchor_samples,offset)-1)
   if keep:anchor_samples=anchor_samples[keep:];anchor_times=anchor_times[keep:]
   emit(dict(type='batch',engine=ENGINE,segments=rows,processed=round(offset/RATE,6),media_processed=round(media_processed,3),elapsed=round(time.monotonic()-started,2)))
  for frame in source.decode(stream):
   for converted in resampler.resample(frame):
    append_frame(converted)
    if len(buffer)+count>=CORE+LOOKAHEAD:
     buffer=np.concatenate([buffer,*pieces]);pieces=[];count=0
     while len(buffer)>=CORE+LOOKAHEAD:process()
  for converted in resampler.resample(None):
   append_frame(converted)
  if skip:raise ValueError('Позиция продолжения за концом записи')
  if pieces:buffer=np.concatenate([buffer,*pieces])
  if len(buffer):process(final=True)
  emit(dict(type='done',engine=ENGINE,elapsed=round(time.monotonic()-started,2),duration=duration))

if __name__=='__main__':main()
