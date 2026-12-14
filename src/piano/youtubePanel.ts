import { invoke } from '@tauri-apps/api/core';
import { parseYouTubeSource } from './youtubeSource';
import './youtubePlayer.css';
export interface YouTubeAnimationState { active: boolean; playing: boolean; title: string }
export type YouTubeControl = 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'exit';
interface QueueItem { videoId: string; title: string }
interface AudioSource { url: string; title: string; duration: number }
export interface YouTubeBackend { playlist(id: string): Promise<QueueItem[]>; resolve(id: string): Promise<AudioSource> }
const nativeBackend: YouTubeBackend = {
  playlist: playlistId => invoke('youtube_playlist',{playlistId}),
  resolve: videoId => invoke('youtube_resolve',{videoId}),
};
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
  private queue: QueueItem[]=[];
  private index=-1;
  private repeat: 'off'|'all'|'one'='off';
  private state: YouTubeAnimationState={active:false,playing:false,title:''};
  private generation=0;
  private loading=false;
  private hint: HTMLElement;
  private duration=0;
  constructor(private host: HTMLElement,private onState:(state:YouTubeAnimationState)=>void,private backend=nativeBackend) {
    host.classList.add('kc-youtube');
    host.innerHTML=`<div class="yt-heading"><span class="yt-eyebrow">KUROCAT · MUSIC ROOM</span><span class="yt-live"><i></i> YouTube Audio</span></div>
      <div class="yt-now"><div class="yt-record" aria-hidden="true"><div class="yt-record-label"><span>KURO<br>CAT</span></div></div><div class="yt-track"><span class="yt-track-label">NOW PLAYING</span><h2 class="yt-title">Một chút nhạc,<br>một chút vui.</h2><p class="yt-subtitle">Dán link, để mèo đàn cùng anh.</p><div class="yt-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></div></div>
      <div class="yt-timeline"><input class="yt-seek" type="range" min="0" max="1" step="0.1" value="0" disabled aria-label="Tua bản nhạc"><div class="yt-times"><span class="yt-elapsed">0:00</span><span class="yt-total">0:00</span></div></div>
      <div class="yt-transport"><button class="yt-small yt-repeat" type="button" aria-label="Chế độ lặp: Tắt" title="Lặp: Tắt">${icon('repeat')}<span></span></button><button class="yt-small" data-action="previous" type="button" aria-label="Bài trước">${icon('prev')}</button><button class="yt-play" data-action="toggle" type="button" aria-label="Phát nhạc">${icon('play')}</button><button class="yt-small" data-action="next" type="button" aria-label="Bài tiếp theo">${icon('next')}</button><button class="yt-small" data-action="stop" type="button" aria-label="Dừng nhạc">${icon('stop')}</button></div>
      <div class="yt-volume">${icon('volume')}<input type="range" min="0" max="1" step="0.01" value="0.75" aria-label="Âm lượng YouTube"><span>75%</span></div>
      <p class="yt-status" role="status" aria-live="polite">Sẵn sàng cho bài anh thích.</p>
      <details class="yt-import" open><summary>${icon('plus')} Thêm nhạc <small>video / playlist</small></summary><form><label class="yt-input-label" for="kc-yt-url">Mỗi dòng một link YouTube</label><textarea id="kc-yt-url" rows="3" required placeholder="https://youtu.be/…\nhttps://youtube.com/playlist?list=…"></textarea><button type="submit">Thêm vào hàng chờ ${icon('plus')}</button></form></details>
      <div class="yt-queue-head"><h3>Hàng chờ <span>0</span></h3><span class="yt-queue-caption">CỨ THẾ MÀ CHILL</span></div><ol class="yt-queue" aria-label="Hàng chờ YouTube"></ol><p class="yt-empty">Chưa có bài nào. Thêm vài link anh thích nhé.</p>`;
    this.hint=host.querySelector('.yt-status')!;
    this.audio.preload='metadata';this.audio.volume=.75;
    try {
      const saved=JSON.parse(localStorage.getItem('kurocat_audio_queue_v2')||'{}');
      if(Array.isArray(saved.items))this.queue=saved.items.filter((item:QueueItem)=>/^[\w-]{11}$/.test(item.videoId)&&typeof item.title==='string');
      if(Number.isInteger(saved.index)&&saved.index>=0&&saved.index<this.queue.length)this.index=saved.index;
      if(['off','all','one'].includes(saved.repeat))this.repeat=saved.repeat;
      if(typeof saved.volume==='number')this.audio.volume=Math.min(1,Math.max(0,saved.volume));
    }catch{}
    this.renderQueue();this.renderRepeat();this.renderVolume();
    if(this.queue[this.index])this.renderTitle(this.queue[this.index].title);
    host.querySelector('form')!.addEventListener('submit',event=>{event.preventDefault();void this.importLinks();});
    host.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.onclick=()=>this.control(button.dataset.action as YouTubeControl));
    host.querySelector<HTMLButtonElement>('.yt-repeat')!.onclick=()=>{this.repeat=this.repeat==='off'?'all':this.repeat==='all'?'one':'off';this.renderRepeat();this.save();};
    host.querySelector<HTMLInputElement>('.yt-volume input')!.oninput=event=>{this.audio.volume=Number((event.target as HTMLInputElement).value);this.renderVolume();this.save();};
    host.querySelector<HTMLInputElement>('.yt-seek')!.oninput=event=>{if(this.duration>0)this.audio.currentTime=Math.min(this.duration,Number((event.target as HTMLInputElement).value));this.renderTime();};
    this.audio.addEventListener('timeupdate',()=>this.renderTime());
    this.audio.addEventListener('durationchange',()=>{if(Number.isFinite(this.audio.duration))this.duration=this.audio.duration;this.renderTime();});
    this.audio.addEventListener('playing',()=>{this.setState(true);this.hint.textContent='Đang phát · mèo đang đàn cùng anh.';});
    this.audio.addEventListener('pause',()=>{this.setState(false);if(!this.loading)this.hint.textContent='Đã tạm dừng. Hàng chờ vẫn ở đây.';});
    this.audio.addEventListener('waiting',()=>{this.setState(false);this.hint.textContent='Đang tải âm thanh…';});
    this.audio.addEventListener('ended',()=>{
      this.setState(false);
      if(this.repeat==='one'){this.audio.currentTime=0;void this.play();}
      else if(this.index+1<this.queue.length)void this.playIndex(this.index+1);
      else if(this.repeat==='all'&&this.queue.length)void this.playIndex(0);
      else this.hint.textContent='Đã nghe hết hàng chờ. Thêm bài mới hoặc bật lặp nhé.';
    });
    this.audio.addEventListener('error',()=>{if(this.loading)return;this.setState(false);this.hint.textContent='Chưa phát được âm thanh. Bấm vào bài trong hàng chờ để lấy lại link mới.';});
    window.addEventListener('pagehide',()=>this.control('stop'));
  }
  private save():void{try{localStorage.setItem('kurocat_audio_queue_v2',JSON.stringify({items:this.queue,index:this.index,repeat:this.repeat,volume:this.audio.volume}));}catch{}}
  private setState(playing:boolean,active=true):void{
    this.state={active,playing,title:this.queue[this.index]?.title||'YouTube'};
    this.host.classList.toggle('yt-is-playing',playing);
    const button=this.host.querySelector<HTMLButtonElement>('.yt-play')!;button.innerHTML=icon(playing?'pause':'play');button.setAttribute('aria-label',playing?'Tạm dừng nhạc':'Phát nhạc');
    this.onState({...this.state});
  }
  private renderTitle(title:string):void{this.host.querySelector('.yt-title')!.textContent=title;this.host.querySelector('.yt-subtitle')!.textContent='Âm thanh gốc · YouTube';}
  private renderTime():void{
    const seek=this.host.querySelector<HTMLInputElement>('.yt-seek')!;seek.max=String(this.duration||1);seek.disabled=!this.duration;seek.value=String(this.audio.currentTime||0);
    seek.style.setProperty('--progress',`${this.duration?Math.min(100,100*this.audio.currentTime/this.duration):0}%`);
    this.host.querySelector('.yt-elapsed')!.textContent=time(this.audio.currentTime);this.host.querySelector('.yt-total')!.textContent=time(this.duration);
  }
  private renderRepeat():void{const button=this.host.querySelector('.yt-repeat')!;const label=this.repeat==='one'?'Một bài':this.repeat==='all'?'Cả hàng chờ':'Tắt';button.setAttribute('aria-label',`Chế độ lặp: ${label}`);button.setAttribute('title',`Lặp: ${label}`);button.classList.toggle('is-active',this.repeat!=='off');button.querySelector('span')!.textContent=this.repeat==='one'?'1':'';}
  private renderVolume():void{this.host.querySelector<HTMLInputElement>('.yt-volume input')!.value=String(this.audio.volume);this.host.querySelector('.yt-volume span')!.textContent=`${Math.round(this.audio.volume*100)}%`;}
  private renderQueue():void{
    this.host.querySelector('.yt-queue-head h3 span')!.textContent=String(this.queue.length);this.host.querySelector<HTMLElement>('.yt-empty')!.hidden=!!this.queue.length;
    this.host.querySelector('.yt-queue')!.replaceChildren(...this.queue.map((item,index)=>{
      const row=document.createElement('li');row.className=index===this.index?'is-current':'';
      const number=document.createElement('span');number.className='yt-queue-number';number.textContent=String(index+1).padStart(2,'0');
      const button=document.createElement('button');button.type='button';button.className='yt-queue-track';button.textContent=item.title;if(index===this.index)button.setAttribute('aria-current','true');button.onclick=()=>void this.playIndex(index);
      const remove=document.createElement('button');remove.type='button';remove.className='yt-queue-remove';remove.innerHTML=icon('remove');remove.setAttribute('aria-label',`Bỏ bài ${index+1} khỏi hàng chờ`);remove.onclick=()=>{
        const current=index===this.index;this.queue.splice(index,1);if(index<this.index)this.index--;
        if(current){++this.generation;this.loading=false;this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.index=-1;this.duration=0;this.setState(false);if(this.queue.length)void this.playIndex(Math.min(index,this.queue.length-1));}
        this.save();this.renderQueue();this.renderTime();
      };
      row.append(number,button,remove);return row;
    }));
  }
  private async importLinks():Promise<void>{
    const input=this.host.querySelector('textarea')!,button=this.host.querySelector<HTMLButtonElement>('button[type=submit]')!;
    const raw=input.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(!raw.length)return;
    button.disabled=true;this.hint.textContent='Đang thêm nhạc vào hàng chờ…';
    try{
      const sources=raw.map(url=>parseYouTubeSource(url));const added:QueueItem[]=[];const errors:string[]=[];
      for(const source of sources){try{if(source.playlistId)added.push(...await this.backend.playlist(source.playlistId));else if(source.videoId)added.push({videoId:source.videoId,title:`YouTube · ${source.videoId}`});}catch(error){errors.push(String(error));}}
      if(!added.length)throw new Error(errors[0]||'Không tìm thấy bài trong các link này.');
      const first=this.queue.length;this.queue.push(...added);input.value='';this.save();this.renderQueue();
      this.host.querySelector<HTMLDetailsElement>('.yt-import')!.open=false;
      this.hint.textContent=`Đã thêm ${added.length} bài.${errors.length?' Một số playlist chưa nhập được; các bài khác vẫn được giữ.':''}`;
      if(!this.state.active||this.index<0)void this.playIndex(first);
    }catch(error){this.hint.textContent=error instanceof Error?error.message:String(error);}
    finally{button.disabled=false;}
  }
  private async play():Promise<void>{try{await this.audio.play();}catch{this.setState(false);this.hint.textContent='Âm thanh đã sẵn sàng. Anh bấm Phát để bắt đầu nhé.';}}
  private async playIndex(index:number):Promise<void>{
    const item=this.queue[index];if(!item)return;
    const generation=++this.generation;this.loading=true;this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.index=index;this.duration=0;this.renderTime();this.renderTitle(item.title);this.renderQueue();this.save();this.setState(false);
    this.hint.textContent='Đang mở bài nhạc…';this.host.classList.add('yt-is-loading');
    try{
      const result=await this.backend.resolve(item.videoId);if(generation!==this.generation)return;
      item.title=result.title;this.duration=result.duration||0;this.audio.src=result.url;this.loading=false;
      this.renderTitle(item.title);this.renderQueue();this.renderTime();this.save();await this.play();
    }catch(error){if(generation!==this.generation)return;this.loading=false;this.setState(false);this.hint.textContent=String(error);}
    finally{if(generation===this.generation)this.host.classList.remove('yt-is-loading');}
  }
  public control(action:YouTubeControl):void{
    if(action==='exit'||action==='stop'){++this.generation;this.loading=false;this.audio.pause();if(this.audio.readyState)this.audio.currentTime=0;this.setState(false,action!=='exit');this.renderTime();this.hint.textContent='Đã dừng. Hàng chờ vẫn được giữ lại.';return;}
    if(action==='pause'){this.audio.pause();return;}
    if(action==='toggle'){
      if(this.loading)return;
      if(!this.audio.paused)this.audio.pause();else if(this.audio.getAttribute('src'))void this.play();else if(this.queue.length)void this.playIndex(Math.max(0,this.index));else this.host.querySelector<HTMLDetailsElement>('.yt-import')!.open=true;
    }
    if(action==='next'){if(this.index+1<this.queue.length)void this.playIndex(this.index+1);else if(this.repeat==='all'&&this.queue.length)void this.playIndex(0);}
    if(action==='previous'){if(this.audio.currentTime>3){this.audio.currentTime=0;this.renderTime();}else if(this.index>0)void this.playIndex(this.index-1);else if(this.repeat==='all'&&this.queue.length)void this.playIndex(this.queue.length-1);}
  }
}
