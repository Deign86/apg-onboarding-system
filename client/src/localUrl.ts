import { useEffect, useState } from 'react';
import { inDesktopApp } from './place.ts';

/**
 * Pictures, PDFs and downloads that point straight at `/api/…`. On the office server the browser fetches those
 * addresses itself. In the desktop app the server runs in the page and answers only `fetch`, so the bytes are fetched
 * there and shown from a blob address instead.
 */

/** An address that cannot load, so an <img>'s onError still says the file is missing. */
const FAILED = 'data:,';

/**
 * The addresses to show these from: themselves on the office server; in the desktop app, blob addresses, each missing
 * from the answer while it loads.
 */
export function useLocalUrls(urls: readonly string[]): Record<string, string | undefined> {
  const desktop = inDesktopApp();
  const key = urls.join('\n');
  const [local, setLocal] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!desktop || !key) return;
    const made: string[] = [];
    let live = true;
    for (const url of key.split('\n')) {
      fetch(url)
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          const href = URL.createObjectURL(await response.blob());
          if (!live) return URL.revokeObjectURL(href);
          made.push(href);
          setLocal((current) => ({ ...current, [url]: href }));
        })
        .catch(() => live && setLocal((current) => ({ ...current, [url]: FAILED })));
    }
    return () => {
      live = false;
      for (const href of made) URL.revokeObjectURL(href);
      setLocal({});
    };
  }, [desktop, key]);
  return desktop ? local : Object.fromEntries(urls.map((url) => [url, url]));
}

/** The address to show `url` from: itself on the office server; in the desktop app, null while it loads. */
export function useLocalUrl(url: string | null): string | null {
  const local = useLocalUrls(url ? [url] : []);
  return url ? (local[url] ?? null) : null;
}

/** The name a download was given (Content-Disposition, preferring the UTF-8 form). */
export function downloadName(response: Response, fallback: string): string {
  const header = response.headers.get('Content-Disposition') ?? '';
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      // A broken name falls through to the plain one.
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? fallback;
}

/** Saves what `url` answers, as `name` or the name the server gives it, the way a download link would. */
export async function downloadLocal(url: string, name?: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) {
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(answer?.error ?? "Couldn't download the file. Try again.");
  }
  const href = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = href;
  link.download = name ?? downloadName(response, 'download');
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}
