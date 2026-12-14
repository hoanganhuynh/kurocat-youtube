/** IDs only cross the player bridge; arbitrary URLs never reach a WebView. */
export interface YouTubeSource { videoId?: string; playlistId?: string }
export function parseYouTubeSource(raw: string): YouTubeSource {
  const url = new URL(raw.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Use an HTTPS YouTube link.');
  const host = url.hostname.toLowerCase();
  if (!['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtu.be'].includes(host)) {
    throw new Error('Paste a YouTube video or playlist link.');
  }
  let videoId: string | undefined;
  if (host.endsWith('youtu.be')) videoId = url.pathname.split('/').filter(Boolean)[0] || undefined;
  else if (url.pathname === '/watch') videoId = url.searchParams.get('v') || undefined;
  else if (/^\/(shorts|live|embed)\//.test(url.pathname)) videoId = url.pathname.split('/')[2];
  else if (url.pathname !== '/playlist') throw new Error('This is not a YouTube video or playlist link.');
  const playlistId = url.searchParams.get('list') || undefined;
  if (videoId && !/^[\w-]{11}$/.test(videoId)) throw new Error('Invalid video ID.');
  if (playlistId && !/^[\w-]{2,160}$/.test(playlistId)) throw new Error('Invalid playlist ID.');
  if (!videoId && !playlistId) throw new Error('This link has no video or playlist.');
  return { ...(videoId ? {videoId} : {}), ...(playlistId ? {playlistId} : {}) };
}
