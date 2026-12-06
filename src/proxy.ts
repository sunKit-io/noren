export const config = { matcher: '/api/:path*' }

export function proxy(request: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return
  const { headers } = request
  if (headers.get('origin') !== new URL(request.url).origin
    || ![null, 'same-origin'].includes(headers.get('sec-fetch-site'))
    || ![null, 'cors', 'same-origin'].includes(headers.get('sec-fetch-mode'))
    || ![null, 'empty'].includes(headers.get('sec-fetch-dest'))) {
    return Response.json({ code: 'invalid_origin' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }
}
