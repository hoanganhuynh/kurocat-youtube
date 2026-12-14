import { parseYouTubeSource, type YouTubeSource } from './youtubeSource';
export interface YouTubeAnimationState { active: boolean; playing: boolean; title: string }
export type YouTubeControl = 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'exit';
const PLAYER_URL = 'https://hoanganhuynh.github.io/kurocat-youtube/player.html';
const PLAYER_ORIGIN = new URL(PLAYER_URL).origin;
/** Remote frame has no Tauri permissions. Accept only animation state from our exact frame. */
export class YouTubePanel {
  private frame: HTMLIFrameElement | null = null;
  private source: YouTubeSource | null = null;
  private ready = false;
  private session = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  private state: YouTubeAnimationState = {active:false,playing:false,title:''};
  private hint: HTMLElement;
  constructor(private host: HTMLElement, private onState: (state: YouTubeAnimationState) => void) {
    host.innerHTML = `<form class="kc-yt-form"><label for="kc-yt-url">YouTube · video / playlist</label>
      <div class="kc-yt-input-row"><input id="kc-yt-url" type="url" required placeholder="https://www.youtube.com/playlist?list=…" autocomplete="off"><button type="submit">Phát</button></div></form>
      <p class="kc-yt-hint" role="status" aria-live="polite">Nghe nhạc gốc từ YouTube, mèo diễn animation đàn. Không cần MIDI.</p>
      <div class="kc-yt-player-host"></div><div class="kc-yt-controls" hidden><button type="button" data-action="previous">⏮ Trước</button><button type="button" data-action="toggle">Phát / Pause</button><button type="button" data-action="next">Sau ⏭</button><button type="button" data-action="stop">Dừng</button></div>
      <p class="kc-yt-note">Playlist công khai hoặc không công khai đều dùng được nếu YouTube cho phép nhúng. Giữ mục YouTube mở khi nghe; đóng bảng hoặc đổi mục sẽ tạm dừng. Animation minh hoạ, không khớp từng nốt.</p>`;
    this.hint = host.querySelector('.kc-yt-hint')!;
    const input = host.querySelector('input')!;
    try { input.value = localStorage.getItem('kurocat_youtube_link_v1') || ''; } catch {}
    host.querySelector('form')!.addEventListener('submit', event => {
      event.preventDefault();
      try {
        this.source = parseYouTubeSource(input.value);
        try { localStorage.setItem('kurocat_youtube_link_v1',input.value); } catch {}
        this.hint.textContent = 'Đang mở YouTube… Nếu chưa phát, bấm Play trên video.';
        this.setState({active:true,playing:false,title:'YouTube'});
        if (!this.frame) this.createFrame();
        if (this.ready) this.send('load', this.source);
      } catch (error) { this.hint.textContent = error instanceof Error ? error.message : 'Link chưa hợp lệ.'; }
    });
    host.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button => {
      button.addEventListener('click', () => this.control(button.dataset.action as YouTubeControl));
    });
    window.addEventListener('message',this.receive);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.control('pause'); });
    window.addEventListener('pagehide', () => this.control('stop'));
  }
  private createFrame(): void {
    const frame = document.createElement('iframe');
    frame.title = 'YouTube player';
    frame.src = `${PLAYER_URL}#${encodeURIComponent(this.session)}`;
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation allow-popups');
    frame.allowFullscreen = true;
    this.frame = frame;
    this.host.querySelector('.kc-yt-player-host')!.appendChild(frame);
    this.host.querySelector<HTMLElement>('.kc-yt-controls')!.hidden = false;
    frame.addEventListener('load', () => {
      this.ready = false;
      this.send('hello');
    });
  }
  private send(action: string, source?: YouTubeSource): void {
    this.frame?.contentWindow?.postMessage({channel:'kurocat-youtube',session:this.session,action,source},PLAYER_ORIGIN);
  }
  private setState(state: YouTubeAnimationState): void { this.state = state; this.onState({...state}); }
  private receive = (event: MessageEvent): void => {
    if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== PLAYER_ORIGIN) return;
    const data = event.data;
    if (!data || data.channel !== 'kurocat-youtube' || data.session !== this.session) return;
    if (data.type === 'ready') { this.ready = true; if (this.source) this.send('load',this.source); return; }
    if (data.type === 'state' && typeof data.playing === 'boolean' && typeof data.title === 'string') {
      if (!this.state.active) return;
      if (document.hidden || this.host.classList.contains('hidden')) {
        if (data.playing) this.send('pause');
        data.playing = false;
      }
      this.setState({active:true,playing:data.playing,title:data.title.slice(0,200)});
      this.hint.textContent = data.playing ? `Đang phát · ${data.title || 'YouTube'}` : 'Đã tạm dừng · bấm Play trên video để nghe tiếp.';
    }
    if (data.type === 'error' && typeof data.message === 'string') {
      this.setState({...this.state,playing:false}); this.hint.textContent = data.message.slice(0,300);
    }
  };
  public control(action: YouTubeControl): void {
    if (!this.frame || !this.state.active) return;
    this.send(action === 'exit' ? 'stop' : action);
    if (action === 'exit') { this.source = null; this.setState({active:false,playing:false,title:''}); this.hint.textContent = 'Đã dừng YouTube. Chọn Songs để nghe piano như cũ.'; }
    else if (action === 'stop') { this.setState({...this.state,playing:false}); this.hint.textContent = 'Đã dừng. Chọn Songs để trở lại piano hoặc bấm Phát để nghe YouTube.'; }
    else if (action === 'pause') this.setState({...this.state,playing:false});
  }
}
