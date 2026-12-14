import { invoke } from '@tauri-apps/api/core';
import { parseYouTubeSource } from './youtubeSource';
import './youtubePlayer.css';
export interface YouTubeAnimationState { active: boolean; playing: boolean; title: string }
export type YouTubeControl = 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'exit';
interface QueueItem { videoId: string; title: string }
interface AudioSource { url: string; title: string; duration: number }
interface CachedAudio extends AudioSource { fetchedAt: number }
export interface YouTubeBackend {
  playlist(id: string, videoId?: string): Promise<QueueItem[]>;
  resolve(id: string): Promise<AudioSource>;
  prefetch?(id: string): Promise<AudioSource>;
  cancel?(): void;
}
const nativeBackend: YouTubeBackend = {
  playlist: (playlistId, videoId) => invoke('youtube_playlist',{playlistId,...(videoId?{videoId}:{})}),
  resolve: videoId => invoke('youtube_resolve',{videoId}),
  prefetch: videoId => invoke('youtube_prefetch',{videoId}),
  cancel: () => { void invoke('youtube_cancel_resolve').catch(()=>{}); },
};
const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const PREFETCH_AHEAD = 8;
const ICONS: Record<string,string> = {
 play:'<path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none"/>',pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',
 next:'<path d="m5 5 11 7-11 7z" fill="currentColor" stroke="none"/><path d="M19 5v14"/>',prev:'<path d="m19 5-11 7 11 7z" fill="currentColor" stroke="none"/><path d="M5 5v14"/>',
 repeat:'<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
 volume:'<path d="m11 4-6 5H2v6h3l6 5zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
 stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',remove:'<path d="m6 6 12 12M18 6 6 18"/>',
};
function icon(name: string): string { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`; }
function time(value: number): string { const s=Math.max(0,Math.floor(value||0));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; }
/** Audio-only player; all YouTube extraction stays in the native app. No web page receives stream URLs. */
export class YouTubePanel {
  private audio = new Audio();
  private preloadAudio = new Audio();
  private queue: QueueItem[]=[];
  private index=-1;
  private repeat: 'off'|'all'|'one'='off';
  private autoplay=true;
  private state: YouTubeAnimationState={active:false,playing:false,title:''};
  private generation=0;
  private loading=false;
  private retried=false;
  private started=false;
  private usedCache=false;
  private refreshedCache=false;
  private isSeeking=false;
  private pendingSeek: number | null = null;
  private cache = new Map<string, CachedAudio>();
  private prefetching = false;
  private prefetchGen = 0;
  private inflightPrefetch: { videoId: string; promise: Promise<AudioSource> } | null = null;
  private hint: HTMLElement;
  private duration=0;
  constructor(private host: HTMLElement,private onState:(state:YouTubeAnimationState)=>void,private backend=nativeBackend) {
    host.classList.add('kc-youtube');
    host.innerHTML=`<div class="yt-heading"><span class="yt-eyebrow">KUROCAT · MUSIC ROOM</span><span class="yt-live"><i></i> YouTube Audio</span></div>
      <details class="yt-import" open><summary>${icon('plus')} Add music <small>video / playlist</small></summary><form><label class="yt-input-label" for="kc-yt-url">One YouTube link per line</label><textarea id="kc-yt-url" rows="2" required placeholder="https://youtu.be/…\nhttps://youtube.com/playlist?list=…"></textarea><button type="submit">Add to queue ${icon('plus')}</button></form></details>
      <div class="yt-now"><div class="yt-record" aria-hidden="true"><div class="yt-record-label"><span>KURO<br>CAT</span></div></div><div class="yt-track"><span class="yt-track-label">NOW PLAYING</span><h2 class="yt-title">A little music.<br>A little magic.</h2><p class="yt-subtitle">Your songs. One happy little pianist.</p><div class="yt-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></div></div>
      <div class="yt-timeline"><input class="yt-seek" type="range" min="0" max="1" step="0.1" value="0" disabled aria-label="Seek track"><div class="yt-times"><span class="yt-elapsed">0:00</span><span class="yt-total">0:00</span></div></div>
      <div class="yt-transport"><button class="yt-small yt-repeat" type="button" aria-label="Repeat: Off" title="Repeat: Off">${icon('repeat')}<span></span></button><button class="yt-small" data-action="previous" type="button" aria-label="Previous track">${icon('prev')}</button><button class="yt-play" data-action="toggle" type="button" aria-label="Play music">${icon('play')}</button><button class="yt-small" data-action="next" type="button" aria-label="Next track">${icon('next')}</button><button class="yt-small" data-action="stop" type="button" aria-label="Stop music">${icon('stop')}</button></div>
      <div class="yt-audio-row"><div class="yt-volume">${icon('volume')}<input type="range" min="0" max="1" step="0.01" value="0.75" aria-label="YouTube volume"><span>75%</span></div><button class="yt-autoplay" type="button" role="switch" aria-checked="true" title="Auto-play next track"><span>Auto play</span><i></i></button></div>
      <p class="yt-status" role="status" aria-live="polite">Ready for your favorite songs.</p>
      <div class="yt-queue-head"><h3>Queue <span>0</span></h3><span class="yt-queue-caption">STAY A LITTLE LONGER</span><button class="yt-queue-clear" type="button" hidden>Clear queue</button></div><ol class="yt-queue" aria-label="Queue YouTube"></ol><p class="yt-empty">Your queue is quiet. Add a few favorites.</p>`;
    this.hint=host.querySelector('.yt-status')!;
    this.audio.preload='auto';this.audio.volume=.75;
    this.preloadAudio.preload='auto';this.preloadAudio.muted=true;
    try {
      const saved=JSON.parse(localStorage.getItem('kurocat_audio_queue_v2')||'{}');
      if(Array.isArray(saved.items))this.queue=saved.items.filter((item:QueueItem)=>/^[\w-]{11}$/.test(item.videoId)&&typeof item.title==='string');
      if(Number.isInteger(saved.index)&&saved.index>=0&&saved.index<this.queue.length)this.index=saved.index;
      if(['off','all','one'].includes(saved.repeat))this.repeat=saved.repeat;
      if(typeof saved.autoplay==='boolean')this.autoplay=saved.autoplay;
      if(typeof saved.volume==='number')this.audio.volume=Math.min(1,Math.max(0,saved.volume));
    }catch{}
    this.renderQueue();this.renderRepeat();this.renderAutoplay();this.renderVolume();
    this.host.querySelector<HTMLDetailsElement>('.yt-import')!.open=this.queue.length===0;
    if(this.queue[this.index])this.renderTitle(this.queue[this.index].title);
    if(this.queue.length)this.schedulePrefetch();
    host.querySelector('form')!.addEventListener('submit',event=>{event.preventDefault();void this.importLinks();});
    host.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.onclick=()=>this.control(button.dataset.action as YouTubeControl));
    host.querySelector<HTMLButtonElement>('.yt-repeat')!.onclick=()=>{this.repeat=this.repeat==='off'?'all':this.repeat==='all'?'one':'off';this.renderRepeat();this.save();};
    host.querySelector<HTMLButtonElement>('.yt-autoplay')!.onclick=()=>{this.autoplay=!this.autoplay;this.renderAutoplay();this.save();};
    host.querySelector<HTMLButtonElement>('.yt-queue-clear')!.onclick=()=>this.clearQueue();
    host.querySelector<HTMLInputElement>('.yt-volume input')!.oninput=event=>{this.audio.volume=Number((event.target as HTMLInputElement).value);this.renderVolume();this.save();};
    const seek=host.querySelector<HTMLInputElement>('.yt-seek')!;
    const beginSeek=()=>{if(this.duration>0)this.isSeeking=true;};
    const commitSeek=()=>{
      this.isSeeking=false;
      if(this.pendingSeek===null||this.duration<=0)return;
      const target=Math.min(this.duration,Math.max(0,this.pendingSeek));
      this.pendingSeek=null;
      this.audio.currentTime=target;
      this.renderTime();
    };
    seek.addEventListener('pointerdown',beginSeek);
    seek.addEventListener('mousedown',beginSeek);
    seek.addEventListener('touchstart',beginSeek,{passive:true});
    seek.oninput=()=>{
      if(this.duration<=0)return;
      this.pendingSeek=Math.min(this.duration,Math.max(0,Number(seek.value)));
      this.renderTime();
    };
    seek.onchange=commitSeek;
    seek.addEventListener('pointerup',commitSeek);
    seek.addEventListener('mouseup',commitSeek);
    seek.addEventListener('keyup',commitSeek);
    seek.addEventListener('blur',commitSeek);
    this.audio.addEventListener('timeupdate',()=>this.renderTime());
    this.audio.addEventListener('durationchange',()=>{if(Number.isFinite(this.audio.duration))this.duration=this.audio.duration;this.renderTime();});
    this.audio.addEventListener('seeked',()=>{
      if(!this.state.active)return;
      this.renderTime();
      if(!this.audio.paused&&this.audio.readyState>=2){this.started=true;this.setState(true);this.hint.textContent='Playing. Your little pianist is on stage.';}
    });
    this.audio.addEventListener('playing',()=>{if(!this.state.active)return;this.started=true;this.setState(true);this.hint.textContent='Playing. Your little pianist is on stage.';});
    this.audio.addEventListener('pause',()=>{if(!this.state.active)return;this.setState(false);if(!this.loading)this.hint.textContent='Paused. Your queue is right here.';});
    this.audio.addEventListener('waiting',()=>{if(!this.state.active)return;this.setState(false);this.hint.textContent='Buffering…';});
    this.audio.addEventListener('ended',()=>{
      if(!this.state.active)return;
      this.setState(false);
      if(this.repeat==='one'){this.audio.currentTime=0;void this.play();}
      else if(!this.autoplay){this.hint.textContent='Track ended. Auto-play is off.';}
      else if(this.index+1<this.queue.length)void this.playIndex(this.index+1);
      else if(this.repeat==='all'&&this.queue.length)void this.playIndex(0);
      else this.hint.textContent='End of queue. Add more music or turn on repeat.';
    });
    this.audio.addEventListener('error',()=>{
      if(this.loading||!this.state.active)return;
      const src=this.audio.getAttribute('src');
      if(!this.started&&!this.retried&&src){
        this.retried=true;const gen=this.generation;this.hint.textContent='Buffering stream…';
        window.setTimeout(()=>{if(gen!==this.generation||!this.state.active||this.loading)return;this.audio.src=src;void this.play();},1500);
        return;
      }
      const item=this.queue[this.index];
      if(this.usedCache&&!this.refreshedCache&&item){
        this.cache.delete(item.videoId);
        void this.playIndex(this.index,true);
        return;
      }
      this.setState(false);this.hint.textContent='Could not play this stream. Select the track again to refresh its link.';
    });
    window.addEventListener('pagehide',()=>this.control('exit'));
  }
  private getCached(videoId:string):CachedAudio|null{
    const entry=this.cache.get(videoId);
    if(!entry)return null;
    if(Date.now()-entry.fetchedAt>CACHE_TTL_MS){this.cache.delete(videoId);return null;}
    return entry;
  }
  private warmNextAudio():void{
    const nextIndex=this.index>=0&&this.index+1<this.queue.length?this.index+1:(this.index<0&&this.queue.length?0:-1);
    const next=nextIndex>=0?this.queue[nextIndex]:undefined;
    const cached=next?this.getCached(next.videoId):null;
    if(cached&&this.preloadAudio.getAttribute('src')!==cached.url){this.preloadAudio.src=cached.url;}
  }
  private schedulePrefetch():void{
    this.warmNextAudio();
    if(this.prefetching||this.loading||!this.queue.length)return;
    void this.runPrefetch();
  }
  private async runPrefetch():Promise<void>{
    const prefetchFn=this.backend.prefetch;
    if(!prefetchFn)return;
    this.prefetching=true;
    const gen=this.prefetchGen;
    try{
      const start=Math.max(0,this.index);
      const count=Math.min(this.queue.length,PREFETCH_AHEAD);
      for(let offset=0;offset<count;offset++){
        if(gen!==this.prefetchGen||this.loading)break;
        const idx=(start+offset)%this.queue.length;
        const item=this.queue[idx];
        if(!item||this.getCached(item.videoId))continue;
        const promise=prefetchFn(item.videoId);
        this.inflightPrefetch={videoId:item.videoId,promise};
        try{
          const res=await promise;
          if(gen!==this.prefetchGen)break;
          this.cache.set(item.videoId,{...res,fetchedAt:Date.now()});
          if(item.title!==res.title&&item.title.startsWith('YouTube · ')){
            item.title=res.title;
            this.save();
            const rowBtn=this.host.querySelectorAll<HTMLButtonElement>('.yt-queue-track')[idx];
            if(rowBtn)rowBtn.textContent=res.title;
          }
          this.warmNextAudio();
        }catch{}
        finally{if(this.inflightPrefetch?.promise===promise)this.inflightPrefetch=null;}
        await new Promise(r=>window.setTimeout(r,250));
      }
    }finally{this.prefetching=false;}
  }
  private save():void{try{localStorage.setItem('kurocat_audio_queue_v2',JSON.stringify({items:this.queue,index:this.index,repeat:this.repeat,autoplay:this.autoplay,volume:this.audio.volume}));}catch{}}
  private setState(playing:boolean,active=true):void{
    this.state={active,playing,title:this.queue[this.index]?.title||'YouTube'};
    this.host.classList.toggle('yt-is-playing',playing);
    const button=this.host.querySelector<HTMLButtonElement>('.yt-play')!;button.innerHTML=icon(playing?'pause':'play');button.setAttribute('aria-label',playing?'Pause music':'Play music');
    this.onState({...this.state});
  }
  private renderTitle(title?:string):void{
    const titleEl=this.host.querySelector('.yt-title')!,subEl=this.host.querySelector('.yt-subtitle')!;
    if(title){titleEl.textContent=title;subEl.textContent='Original audio · YouTube';}
    else{titleEl.innerHTML='A little music.<br>A little magic.';subEl.textContent='Your songs. One happy little pianist.';}
  }
  private renderTime():void{
    const seek=this.host.querySelector<HTMLInputElement>('.yt-seek')!;seek.max=String(this.duration||1);seek.disabled=!this.duration;
    const shown=(this.isSeeking&&this.pendingSeek!==null)?this.pendingSeek:(this.audio.currentTime||0);
    if(!this.isSeeking)seek.value=String(shown);
    seek.style.setProperty('--progress',`${this.duration?Math.min(100,100*shown/this.duration):0}%`);
    this.host.querySelector('.yt-elapsed')!.textContent=time(shown);this.host.querySelector('.yt-total')!.textContent=time(this.duration);
  }
  private renderRepeat():void{const button=this.host.querySelector('.yt-repeat')!;const label=this.repeat==='one'?'One track':this.repeat==='all'?'Entire queue':'Off';button.setAttribute('aria-label',`Repeat: ${label}`);button.setAttribute('title',`Repeat: ${label}`);button.classList.toggle('is-active',this.repeat!=='off');button.querySelector('span')!.textContent=this.repeat==='one'?'1':'';}
  private renderAutoplay():void{const button=this.host.querySelector<HTMLButtonElement>('.yt-autoplay')!;button.setAttribute('aria-checked',String(this.autoplay));button.classList.toggle('is-active',this.autoplay);button.title=`Auto play: ${this.autoplay?'On':'Off'}`;}
  private renderVolume():void{this.host.querySelector<HTMLInputElement>('.yt-volume input')!.value=String(this.audio.volume);this.host.querySelector('.yt-volume span')!.textContent=`${Math.round(this.audio.volume*100)}%`;}
  private clearQueue():void{
    if(!this.queue.length)return;
    ++this.generation;++this.prefetchGen;this.loading=false;this.isSeeking=false;this.pendingSeek=null;this.backend.cancel?.();this.host.classList.remove('yt-is-loading');
    this.audio.pause();this.audio.removeAttribute('src');this.audio.load();
    this.preloadAudio.removeAttribute('src');this.preloadAudio.load();
    this.queue=[];this.index=-1;this.duration=0;
    this.setState(false,false);this.renderTitle();this.save();this.renderQueue();this.renderTime();
    this.host.querySelector<HTMLDetailsElement>('.yt-import')!.open=true;
    this.hint.textContent='Queue cleared. Ready for new songs.';
  }
  private renderQueue():void{
    const hasItems=this.queue.length>0;
    this.host.querySelector('.yt-queue-head h3 span')!.textContent=String(this.queue.length);
    this.host.querySelector<HTMLElement>('.yt-queue-caption')!.hidden=hasItems;
    this.host.querySelector<HTMLButtonElement>('.yt-queue-clear')!.hidden=!hasItems;
    this.host.querySelector<HTMLElement>('.yt-empty')!.hidden=hasItems;
    this.host.querySelector('.yt-queue')!.replaceChildren(...this.queue.map((item,index)=>{
      const row=document.createElement('li');row.className=index===this.index?'is-current':'';
      const number=document.createElement('span');number.className='yt-queue-number';number.textContent=String(index+1).padStart(2,'0');
      const button=document.createElement('button');button.type='button';button.className='yt-queue-track';button.textContent=item.title;if(index===this.index)button.setAttribute('aria-current','true');button.onclick=()=>void this.playIndex(index);
      const remove=document.createElement('button');remove.type='button';remove.className='yt-queue-remove';remove.innerHTML=icon('remove');remove.setAttribute('aria-label',`Remove track ${index+1} from queue`);remove.onclick=()=>{
        const current=index===this.index;this.queue.splice(index,1);if(index<this.index)this.index--;
        if(current){++this.generation;this.loading=false;this.isSeeking=false;this.pendingSeek=null;this.backend.cancel?.();this.host.classList.remove('yt-is-loading');this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.index=-1;this.duration=0;this.setState(false,this.queue.length>0);if(this.queue.length)void this.playIndex(Math.min(index,this.queue.length-1));else this.renderTitle();}
        this.save();this.renderQueue();this.renderTime();this.schedulePrefetch();
      };
      row.append(number,button,remove);return row;
    }));
  }
  private async importLinks():Promise<void>{
    const input=this.host.querySelector('textarea')!,button=this.host.querySelector<HTMLButtonElement>('button[type=submit]')!;
    const raw=input.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(!raw.length)return;
    button.disabled=true;this.hint.textContent='Adding songs to your queue…';
    try{
      const sources=raw.map(url=>parseYouTubeSource(url));const added:QueueItem[]=[];const errors:string[]=[];
      for(const source of sources){
        try{
          if(source.playlistId){
            try{added.push(...await this.backend.playlist(source.playlistId,source.videoId));}
            catch(error){
              if(source.videoId)added.push({videoId:source.videoId,title:`YouTube · ${source.videoId}`});
              else throw error;
            }
          }else if(source.videoId)added.push({videoId:source.videoId,title:`YouTube · ${source.videoId}`});
        }catch(error){errors.push(String(error));}
      }
      if(!added.length)throw new Error(errors[0]||'No playable tracks were found in these links.');
      const first=this.queue.length;this.queue.push(...added);if(this.index<0)this.index=first;input.value='';this.save();this.renderQueue();
      this.host.querySelector<HTMLDetailsElement>('.yt-import')!.open=false;
      if(this.autoplay&&(!this.state.active||!this.audio.getAttribute('src'))){
        this.hint.textContent=`Added ${added.length} tracks.${errors.length?' Some playlists could not be imported. Your other tracks are safe.':''}`;
        void this.playIndex(first);
      }else{
        this.renderTitle(this.queue[this.index]?.title);
        this.hint.textContent=`Added ${added.length} tracks.${this.autoplay?'':' Press Play when ready.'}`;
        this.schedulePrefetch();
      }
    }catch(error){this.hint.textContent=error instanceof Error?error.message:String(error);}
    finally{button.disabled=false;}
  }
  private async play():Promise<void>{const generation=this.generation;try{await this.audio.play();}catch{if(generation!==this.generation||!this.state.active)return;this.setState(false);this.hint.textContent='Your track is ready. Press Play to start.';}}
  private async playIndex(index:number,forceRefresh=false):Promise<void>{
    const item=this.queue[index];if(!item)return;
    const generation=++this.generation;this.loading=true;this.retried=false;this.started=false;this.usedCache=false;this.refreshedCache=forceRefresh;this.isSeeking=false;this.pendingSeek=null;
    this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.index=index;this.duration=0;this.renderTime();this.renderTitle(item.title);this.renderQueue();this.save();this.setState(false);
    this.hint.textContent='Opening your track…';this.host.classList.add('yt-is-loading');
    try{
      let result: AudioSource | null = forceRefresh ? null : this.getCached(item.videoId);
      if(result){this.usedCache=true;}
      else if(!forceRefresh && this.inflightPrefetch?.videoId===item.videoId){
        try{result=await this.inflightPrefetch.promise;this.cache.set(item.videoId,{...result,fetchedAt:Date.now()});this.usedCache=true;}catch{result=null;}
      }
      if(!result){
        result=await this.backend.resolve(item.videoId);
        if(generation!==this.generation)return;
        this.cache.set(item.videoId,{...result,fetchedAt:Date.now()});
      }
      if(generation!==this.generation)return;
      item.title=result.title;this.duration=result.duration||0;this.audio.src=result.url;this.loading=false;
      this.renderTitle(item.title);this.renderQueue();this.renderTime();this.save();
      this.schedulePrefetch();
      await this.play();
    }catch(error){if(generation!==this.generation)return;this.loading=false;this.setState(false);this.hint.textContent=String(error);this.schedulePrefetch();}
    finally{if(generation===this.generation)this.host.classList.remove('yt-is-loading');}
  }
  public control(action:YouTubeControl):void{
    if(action==='stop'&&!this.state.active)return;
    if(action==='exit'||action==='stop'){++this.generation;++this.prefetchGen;this.loading=false;this.isSeeking=false;this.pendingSeek=null;this.backend.cancel?.();this.host.classList.remove('yt-is-loading');this.audio.pause();if(this.audio.readyState)this.audio.currentTime=0;this.preloadAudio.removeAttribute('src');this.preloadAudio.load();this.setState(false,action!=='exit');this.renderTime();this.hint.textContent='Stopped. Your queue has been saved.';return;}
    if(action==='pause'){this.audio.pause();return;}
    if(action==='toggle'){
      if(this.loading)return;
      if(!this.audio.paused)this.audio.pause();else if(this.audio.getAttribute('src')){this.setState(false);void this.play();}else if(this.queue.length)void this.playIndex(Math.max(0,this.index));else{const imp=this.host.querySelector<HTMLDetailsElement>('.yt-import')!;imp.open=true;imp.scrollIntoView?.({block:'nearest'});this.host.querySelector('textarea')?.focus();}
    }
    if(action==='next'){if(this.index+1<this.queue.length)void this.playIndex(this.index+1);else if(this.repeat==='all'&&this.queue.length)void this.playIndex(0);}
    if(action==='previous'){if(this.audio.currentTime>3){this.audio.currentTime=0;this.renderTime();}else if(this.index>0)void this.playIndex(this.index-1);else if(this.repeat==='all'&&this.queue.length)void this.playIndex(this.queue.length-1);}
  }
}
