// src/app/api/download-image/route.ts
import { NextResponse } from 'next/server';

const ALLOWED_IMAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
]);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const imageUrl = searchParams.get('url');
  const rawFilename = (searchParams.get('filename') || '').trim();
  const safeFilename = rawFilename
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 120) || 'image.jpg';

  if (!imageUrl) {
    return new NextResponse('Missing image URL', { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return new NextResponse('Invalid image URL', { status: 400 });
  }

  if (parsed.protocol !== 'https:') {
    return new NextResponse('Only HTTPS URLs are allowed', { status: 400 });
  }

  if (parsed.username || parsed.password || (parsed.port !== '' && parsed.port !== '443')) {
    return new NextResponse('Invalid URL credentials or port', { status: 400 });
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_IMAGE_HOSTS.has(host)) {
    return new NextResponse('Forbidden image host', { status: 403 });
  }

  try {
    // Fetch the image from the allowlisted Firebase/GCS URL without following redirects
    const imageResponse = await fetch(parsed.toString(), {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    if (!imageResponse.ok) {
      throw new Error(`Failed to fetch image: ${imageResponse.statusText}`);
    }

    // Get the image data as a Blob
    const blob = await imageResponse.blob();

    // Get the original content type
    const contentType = imageResponse.headers.get('content-type') || 'application/octet-stream';

    // Create a new response with the image data and correct headers
    // This effectively proxies the image through our server, avoiding CORS issues.
    return new NextResponse(blob, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Image download proxy error:', error);
    return new NextResponse('Failed to download image', { status: 500 });
  }
}
