export function isHtmlPayload(contentType = '', text = '') {
  if (/text\/html/i.test(contentType)) return true;
  const trimmed = String(text || '').trimStart();
  return /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed) || /^<head[\s>]/i.test(trimmed);
}

export function isTransientGatewayResponse(status, contentType = '', text = '') {
  if (status !== 502 && status !== 503 && status !== 504) return false;
  const isJsonType = /application\/json|\+json/i.test(contentType);
  if (isJsonType && !isHtmlPayload(contentType, text)) {
    return false;
  }
  return true;
}

export function parseApiResponsePayload(status, contentType = '', text = '') {
  const raw = String(text || '');
  const html = isHtmlPayload(contentType, raw);
  let data = null;

  if (raw && !html) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  let errorMessage = null;
  if (data && typeof data === 'object' && !Array.isArray(data) && typeof data.error === 'string' && data.error.trim()) {
    errorMessage = data.error.trim();
  } else if (status >= 400) {
    if (status === 502) {
      errorMessage = '服务正在唤醒或网关暂时不可用（HTTP 502），请稍后再试';
    } else if (status === 503) {
      errorMessage = '服务暂不可用（HTTP 503），请稍后再试';
    } else if (status === 504) {
      errorMessage = '网关响应超时（HTTP 504），请稍后再试';
    } else if (status >= 500) {
      errorMessage = `服务端暂时异常（HTTP ${status}），请稍后再试`;
    } else if (!html && raw.trim() && raw.trim().length <= 160) {
      errorMessage = raw.trim();
    } else {
      errorMessage = `请求失败（HTTP ${status}）`;
    }
  }

  const code =
    data && typeof data === 'object' && !Array.isArray(data) && typeof data.code === 'string'
      ? data.code
      : undefined;

  return { data, errorMessage, code };
}
