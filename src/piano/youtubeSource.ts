/** IDs only cross the player bridge; arbitrary URLs never reach a WebView. */
export interface YouTubeSource { videoId?: string; playlistId?: string }
export function parseYouTubeSource(raw: string): YouTubeSource {
  const url = new URL(raw.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Dùng link HTTPS của YouTube.');
  const host = url.hostname.toLowerCase();
  if (!['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtu.be'].includes(host)) {
    throw new Error('Anh dán link video hoặc playlist từ YouTube nhé.');
  }
  let videoId: string | undefined;
  if (host.endsWith('youtu.be')) videoId = url.pathname.slice(1);
  else if (url.pathname === '/watch') videoId = url.searchParams.get('v') || undefined;
  else if (/^\/(shorts|live|embed)\//.test(url.pathname)) videoId = url.pathname.split('/')[2];
  else if (url.pathname !== '/playlist') throw new Error('Link YouTube chưa đúng dạng video hoặc playlist.');
  const playlistId = url.searchParams.get('list') || undefined;
  if (videoId && !/^[\w-]{11}$/.test(videoId)) throw new Error('Mã video chưa hợp lệ.');
  if (playlistId && !/^[\w-]{2,160}$/.test(playlistId)) throw new Error('Mã playlist chưa hợp lệ.');
  if (!videoId && !playlistId) throw new Error('Link chưa có video hoặc playlist.');
  return { ...(videoId ? {videoId} : {}), ...(playlistId ? {playlistId} : {}) };
}
