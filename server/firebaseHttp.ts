import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

export interface FirebaseHttpResponse {
  status: number;
  statusText: string;
  body: string;
}

function getProxyUrl(): string | null {
  const raw =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';
  return raw.trim() || null;
}

function fetchViaHttpsProxy(
  targetUrl: URL,
  proxyUrlStr: string,
  timeoutMs: number,
): Promise<FirebaseHttpResponse> {
  return new Promise((resolve, reject) => {
    const proxy = new URL(proxyUrlStr);
    const targetPort = targetUrl.port ? Number(targetUrl.port) : 443;
    const req = http.request({
      host: proxy.hostname,
      port: proxy.port ? Number(proxy.port) : 80,
      method: 'CONNECT',
      path: `${targetUrl.hostname}:${targetPort}`,
      timeout: timeoutMs,
    });

    const timer = setTimeout(() => {
      req.destroy(new Error(`Request to Firebase timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        clearTimeout(timer);
        socket.destroy();
        reject(new Error(`Proxy CONNECT failed with HTTP ${res.statusCode}`));
        return;
      }

      const tlsSocket = tls.connect({
        socket,
        servername: targetUrl.hostname,
      });

      const httpsReq = https.request(
        {
          hostname: targetUrl.hostname,
          port: targetPort,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Host: targetUrl.hostname,
          },
          createConnection: () => tlsSocket,
        },
        (httpsRes) => {
          const chunks: Buffer[] = [];
          httpsRes.on('data', (chunk: Buffer) => chunks.push(chunk));
          httpsRes.on('end', () => {
            clearTimeout(timer);
            resolve({
              status: httpsRes.statusCode ?? 0,
              statusText: httpsRes.statusMessage ?? '',
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );

      httpsReq.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      httpsReq.end();
    });

    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.end();
  });
}

function formatErrorWithCause(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === 'AbortError') return 'Request to Firebase timed out.';
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error && cause.message) {
    return `${err.message} (${cause.message})`;
  }
  if (cause && typeof cause === 'object' && 'code' in cause) {
    return `${err.message} (${String((cause as { code: unknown }).code)})`;
  }
  return err.message;
}

export async function firebaseGetJson(
  urlStr: string,
  timeoutMs = 8000,
): Promise<FirebaseHttpResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(urlStr, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = await resp.text();
    return {
      status: resp.status,
      statusText: resp.statusText,
      body,
    };
  } catch (fetchErr) {
    const proxyUrl = getProxyUrl();
    if (proxyUrl && urlStr.startsWith('https://')) {
      try {
        return await fetchViaHttpsProxy(new URL(urlStr), proxyUrl, timeoutMs);
      } catch (proxyErr) {
        throw new Error(formatErrorWithCause(proxyErr));
      }
    }
    throw new Error(formatErrorWithCause(fetchErr));
  } finally {
    clearTimeout(timeoutId);
  }
}
