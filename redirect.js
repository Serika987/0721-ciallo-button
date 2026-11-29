const http = require('http');
const fs = require('fs');
const path = require('path');

const port = Number(process.env.REDIRECT_PORT) || 7080;
const targetHost = '0721.gorsu.ch';

// ACME HTTP-01 验证的 webroot。
// Let's Encrypt 会请求 http://<域名>/.well-known/acme-challenge/<token>，
// 这里必须直接返回文件内容，不能 301 到 HTTPS——否则 LE 跟随跳转后会撞上
// 自签证书，验证必然失败。
const ACME_PREFIX = '/.well-known/acme-challenge/';
const ACME_ROOT = path.join(__dirname, 'public', '.well-known', 'acme-challenge');

function serveChallenge(req, res) {
  // 只允许安全文件名：LE token 是 base64url 字符集
  const raw = req.url.slice(ACME_PREFIX.length);
  const token = decodeURIComponent(raw.split('?')[0]);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(token)) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('bad token');
  }

  const filePath = path.join(ACME_ROOT, token);
  // 防御路径穿越：解析后的路径必须仍在 ACME_ROOT 内
  if (!path.resolve(filePath).startsWith(path.resolve(ACME_ROOT))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('forbidden');
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }
    res.writeHead(200, {
      'Content-Type': 'text/plain',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
}

http.createServer((req, res) => {
  if (req.url.startsWith(ACME_PREFIX)) {
    return serveChallenge(req, res);
  }

  const url = 'https://' + targetHost + req.url;
  res.writeHead(301, {
    Location: url,
    'Cache-Control': 'no-cache'
  });
  res.end();
}).listen(port, () => {
  console.log('HTTP->HTTPS redirector running on port ' + port);
  console.log('ACME challenge webroot: ' + ACME_ROOT);
});
