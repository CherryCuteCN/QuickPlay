export function pluginFrameHtml(nonce: string, network: boolean, hasStyles: boolean): string {
  const bridge = `
    (() => {
      // Peer connections are not ordinary resource requests covered by connect-src.
      for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
        Object.defineProperty(globalThis, name, { value: undefined });
      }
      if (${network} && typeof fetch === 'function') {
        const nativeFetch = fetch.bind(globalThis);
        const endpoint = new URL('fetch', location.href);
        const limit = 2 * 1024 * 1024;
        globalThis.fetch = async (input, options) => {
          const resource = new Request(input, options);
          const target = new URL(resource.url);
          if (target.protocol === 'blob:' || target.protocol === 'data:')
            return nativeFetch(resource);
          if (target.protocol !== 'https:')
            throw new TypeError('Plugins can fetch public HTTPS URLs.');
          const body = resource.body ? await resource.arrayBuffer() : new Uint8Array();
          if (body.byteLength > limit)
            throw new TypeError('Plugin request body exceeds 2 MiB.');
          const metadata = JSON.stringify({
            url: target.href, method: resource.method, headers: [...resource.headers], redirect: resource.redirect,
          });
          const payload = new Blob([metadata, String.fromCharCode(10), body], { type: 'text/plain;charset=UTF-8' });
          const response = await nativeFetch(endpoint, {
            method: 'POST', credentials: 'omit', body: payload, signal: resource.signal,
          });
          if (response.headers.has('x-quickplay-fetch-error'))
            throw new TypeError('Plugin network request could not be completed.');
          const finalUrl = response.headers.get('x-quickplay-response-url');
          if (finalUrl) {
            Object.defineProperty(response, 'url', { value: finalUrl });
            Object.defineProperty(response, 'redirected', { value: response.headers.get('x-quickplay-redirected') === '1' });
          }
          return response;
        };
      }
    })();
  `
  return `<!doctype html><html><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>html,body{margin:0;min-height:100%;color-scheme:light dark}body{font-family:system-ui,sans-serif}</style>
    ${hasStyles ? '<link rel="stylesheet" href="style.css">' : ''}
    <script nonce="${nonce}">${bridge}</script>
    </head><body><div id="app"></div><script nonce="${nonce}" src="entry.js" defer></script></body></html>`
}
