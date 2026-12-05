// Runs only for /demo.mp4 (see run_worker_first in wrangler.jsonc). Static
// assets answer a Range request with the whole file and a 200, and Safari
// will not play a video from a server that does that, so this answers byte
// ranges itself with a 206. Every other path is served as a plain asset.
export default {
  async fetch(request, env) {
    const asset = await env.ASSETS.fetch(request);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
    if (asset.status !== 200 || !range || (!range[1] && !range[2])) return asset;

    const body = await asset.arrayBuffer();
    const size = body.byteLength;
    // "bytes=-N" is the last N bytes; "bytes=N-" runs to the end.
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    const headers = new Headers(asset.headers);
    headers.set("Accept-Ranges", "bytes");
    if (start >= size || start > end) {
      headers.set("Content-Range", `bytes */${size}`);
      headers.delete("Content-Length");
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(request.method === "HEAD" ? null : body.slice(start, end + 1), { status: 206, headers });
  },
};
