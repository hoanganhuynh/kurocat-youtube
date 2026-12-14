import { parseYouTubeSource, type YouTubeSource } from './youtubeSource';
export interface YouTubeAnimationState { active: boolean; playing: boolean; title: string }
export type YouTubeControl = 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'exit';
interface QueueItem { id: string; url: string; source: YouTubeSource; title: string }
const PLAYER_URL = 'https://hoanganhuynh.github.io/kurocat-youtube/player.html?v=2';
const PLAYER_ORIGIN = new URL(PLAYER_URL).origin;
const QUEUE_KEY = 'kurocat_youtube_queue_v1';
/** Remote frame has no Tauri permissions. Only its playback state drives silent animation. */
export class YouTubePanel {
  private frame: HTMLIFrameElement | null = null;
  private source: YouTubeSource | null = null;
  private ready = false;
  private session = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  private requestId = '';
  private state: YouTubeAnimationState = {active:false,playing:false,title:''};
  private queue: QueueItem[] = [];
  private index = -1;
  private canNext = false;
  private canPrevious = false;
  private hint: HTMLElement;
  constructor(private host: HTMLElement, private onState: (state: YouTubeAnimationState) => void) {
    host.innerHTML = `<form class="kc-yt-form"><label for="kc-yt-url">YouTube · video / playlist</label>
      <textarea id="kc-yt-url" rows="3" required placeholder="Dán mỗi dòng một link video hoặc playlist YouTube…" autocomplete="off"></textarea><button type="submit">Thêm vào hàng chờ</button></form>
      <p class="kc-yt-hint" role="status" aria-live="polite">Nghe nhạc gốc từ YouTube, mèo diễn animation đàn. Không cần MIDI.</p>
      <div class="kc-yt-player-host"></div><div class="kc-yt-controls" hidden><button type="button" data-action="previous">⏮ Trước</button><button type="button" data-action="toggle">Phát / Pause</button><button type="button" data-action="next">Sau ⏭</button><button type="button" data-action="stop">Dừng</button></div>
      <h3 class="kc-yt-queue-heading">Hàng chờ</h3><ol class="kc-yt-queue" aria-label="Hàng chờ YouTube"></ol>
      <p class="kc-yt-note">Hết một video hoặc playlist sẽ phát link kế tiếp trong hàng chờ. Giữ mục YouTube mở khi nghe; đóng bảng hoặc đổi mục sẽ tạm dừng. Animation minh hoạ, không khớp từng nốt.</p>`;
    this.hint = host.querySelector('.kc-yt-hint')!;
    try {
      const stored = JSON.parse(localStorage.getItem(QUEUE_KEY) || '{}');
      if (Array.isArray(stored.items)) for (const item of stored.items) {
        try { if (typeof item.url === 'string') this.queue.push({id:this.newId(),url:item.url,source:parseYouTubeSource(item.url),title:typeof item.title === 'string' ? item.title.slice(0,200) : item.url}); } catch {}
      }
      if (Number.isInteger(stored.index) && stored.index >= 0 && stored.index < this.queue.length) this.index=stored.index;
    } catch {}
    this.renderQueue();
    const input = host.querySelector('textarea')!;
    host.querySelector('form')!.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const links=input.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
        if (!links.length) throw new Error('Anh dán mỗi dòng một link YouTube nhé.');
        const added=links.map(url=>({id:this.newId(),url,source:parseYouTubeSource(url),title:url}));
        const first=this.queue.length;
        this.queue.push(...added);this.saveQueue();this.renderQueue();input.value='';
        if (!this.state.active || !this.source) this.playIndex(first);
        else this.hint.textContent=`Đã thêm ${added.length} link vào hàng chờ · ${this.state.title}`;
      } catch (error) { this.hint.textContent = error instanceof Error ? error.message : 'Link chưa hợp lệ.'; }
    });
    host.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button => {
      button.addEventListener('click', () => this.control(button.dataset.action as YouTubeControl));
    });
    window.addEventListener('message',this.receive);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.control('pause'); });
    window.addEventListener('pagehide', () => this.control('stop'));
  }
  private newId(): string { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
  private saveQueue(): void { try { localStorage.setItem(QUEUE_KEY,JSON.stringify({items:this.queue.map(({url,title})=>({url,title})),index:this.index})); } catch {} }
  private renderQueue(): void {
    const list=this.host.querySelector('.kc-yt-queue')!;
    list.replaceChildren(...this.queue.map((item,index)=>{
      const row=document.createElement('li');
      const play=document.createElement('button');play.type='button';play.className='kc-yt-queue-play';play.textContent=`${index===this.index ? '▶ ' : ''}${item.source.playlistId ? 'Playlist · ' : ''}${item.title}`;
      if(index===this.index)play.setAttribute('aria-current','true');
      play.title=item.url;play.onclick=()=>this.playIndex(index);
      const remove=document.createElement('button');remove.type='button';remove.className='kc-yt-queue-remove';remove.textContent='×';remove.setAttribute('aria-label',`Bỏ link ${index+1} khỏi hàng chờ`);
      remove.onclick=()=>{
        const current=index===this.index;
        this.queue.splice(index,1);
        if(index<this.index)this.index--;
        if(current){this.send('stop');this.source=null;this.setState({active:true,playing:false,title:'YouTube'});this.index=-1;if(this.queue.length)this.playIndex(Math.min(index,this.queue.length-1));}
        this.saveQueue();this.renderQueue();
      };
      row.append(play,remove);return row;
    }));
    this.host.querySelector('.kc-yt-queue-heading')!.textContent=`Hàng chờ · ${this.queue.length} link`;
  }
  private playIndex(index: number): void {
    const item=this.queue[index];if(!item)return;
    this.index=index;this.source=item.source;this.requestId=this.newId();this.canNext=false;this.canPrevious=false;
    this.saveQueue();this.renderQueue();
    this.hint.textContent='Đang mở YouTube… Nếu chưa phát, bấm Play trên video.';
    this.setState({active:true,playing:false,title:item.title});
    if(!this.frame)this.createFrame();
    if(this.ready)this.send('load',this.source);
  }
  private createFrame(): void {
    const frame = document.createElement('iframe');
    frame.title = 'YouTube player';
    frame.src = `${PLAYER_URL}#${encodeURIComponent(this.session)}`;
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation allow-popups');
    frame.allowFullscreen = true;this.frame = frame;
    this.host.querySelector('.kc-yt-player-host')!.appendChild(frame);
    this.host.querySelector<HTMLElement>('.kc-yt-controls')!.hidden = false;
    frame.addEventListener('load', () => { this.ready = false;this.send('hello'); });
  }
  private send(action: string, source?: YouTubeSource): void {
    this.frame?.contentWindow?.postMessage({channel:'kurocat-youtube',session:this.session,requestId:this.requestId,action,source},PLAYER_ORIGIN);
  }
  private setState(state: YouTubeAnimationState): void { this.state = state;this.onState({...state}); }
  private receive = (event: MessageEvent): void => {
    if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== PLAYER_ORIGIN) return;
    const data = event.data;
    if (!data || data.channel !== 'kurocat-youtube' || data.session !== this.session) return;
    if (data.type === 'ready') {this.ready = true;if(this.source)this.send('load',this.source);return;}
    if(data.requestId !== this.requestId)return;
    if(data.type==='ended' && this.state.active){
      if(document.hidden || this.host.classList.contains('hidden'))return;
      if(this.index+1<this.queue.length)this.playIndex(this.index+1);
      else {this.setState({...this.state,playing:false});this.hint.textContent='Đã phát hết hàng chờ.';}
      return;
    }
    if (data.type === 'state' && typeof data.playing === 'boolean' && typeof data.title === 'string') {
      if (!this.state.active) return;
      if (document.hidden || this.host.classList.contains('hidden')) {if(data.playing)this.send('pause');data.playing=false;}
      this.canNext=data.canNext===true;this.canPrevious=data.canPrevious===true;
      const title=data.title.slice(0,200);
      this.setState({active:true,playing:data.playing,title});
      const item=this.queue[this.index];
      if(item && title && title!=='YouTube' && title!==item.title){item.title=title;this.saveQueue();this.renderQueue();}
      this.hint.textContent = data.playing ? `Đang phát · ${title || 'YouTube'}` : 'Đã tạm dừng · bấm Play trên video để nghe tiếp.';
    }
    if (data.type === 'error' && typeof data.message === 'string') {this.setState({...this.state,playing:false});this.hint.textContent=data.message.slice(0,300);}
  };
  public control(action: YouTubeControl): void {
    if(action==='toggle' && !this.state.active){if(this.queue.length)this.playIndex(Math.max(0,this.index));return;}
    if(!this.frame || !this.state.active)return;
    if(action==='next' && !this.canNext){if(this.index+1<this.queue.length)this.playIndex(this.index+1);return;}
    if(action==='previous' && !this.canPrevious){if(this.index>0)this.playIndex(this.index-1);return;}
    this.send(action==='exit' ? 'stop' : action);
    if(action==='exit'){this.source=null;this.setState({active:false,playing:false,title:''});this.hint.textContent='Đã dừng YouTube. Chọn Songs để nghe piano như cũ.';}
    else if(action==='stop'){this.setState({...this.state,playing:false});this.hint.textContent='Đã dừng. Hàng chờ vẫn được giữ lại.';}
    else if(action==='pause')this.setState({...this.state,playing:false});
  }
}
