import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isHtmlPayload,
  isTransientGatewayResponse,
  parseApiResponsePayload,
} from './httpHelpers.js';

const NGINX_502_HTML =
  '<html> <head><title>502 Bad Gateway</title></head> <body> <center><h1>502 Bad Gateway</h1></center> <hr><center>nginx/1.22.1</center> </body> </html>';

test('parseApiResponsePayload never leaks raw nginx 502 HTML into errorMessage', () => {
  assert.equal(isHtmlPayload('text/html', NGINX_502_HTML), true);
  assert.equal(isHtmlPayload('', NGINX_502_HTML), true);
  assert.equal(isTransientGatewayResponse(502, 'text/html', NGINX_502_HTML), true);

  const parsed = parseApiResponsePayload(502, 'text/html', NGINX_502_HTML);
  assert.equal(parsed.data, null);
  assert.doesNotMatch(parsed.errorMessage, /<html|<body|nginx/i);
  assert.match(parsed.errorMessage, /502/);
});

test('parseApiResponsePayload preserves structured JSON error messages and ignores JSON 503 as gateway HTML', () => {
  const jsonText = JSON.stringify({ error: '支付通道尚未配置收款地址', code: 'BILLING_NOT_CONFIGURED' });
  assert.equal(isTransientGatewayResponse(503, 'application/json; charset=utf-8', jsonText), false);

  const parsed = parseApiResponsePayload(503, 'application/json; charset=utf-8', jsonText);
  assert.equal(parsed.errorMessage, '支付通道尚未配置收款地址');
  assert.equal(parsed.code, 'BILLING_NOT_CONFIGURED');
});
