import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

async function waitFor(check, description) {
  const deadline = performance.now() + 8000;
  while (performance.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(50);
  }
  throw new Error('Timed out: ' + description);
}

async function textIfPresent(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function commands(socket) {
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const response = JSON.parse(event.data);
    const callback = pending.get(response.id);
    if (!callback) return;
    pending.delete(response.id);
    clearTimeout(callback.timer);
    if (response.error) callback.reject(new Error(response.error.message));
    else callback.resolve(response.result);
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Chromium did not answer ' + method));
    }, 5000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

const chromium = process.env.CHROMIUM_BIN ?? 'chromium';
const url = process.env.APP_URL ?? 'http://127.0.0.1:4173/';
const home = await mkdtemp(join(tmpdir(), 'stencilgap-mobile-'));
const flags = ['--headless=new', '--disable-dev-shm-usage', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + home, 'about:blank'];
if (process.env.CHROMIUM_NO_SANDBOX === '1') flags.unshift('--no-sandbox');
const browser = spawn(chromium, flags, { stdio: 'ignore' });
const browserDone = new Promise(resolve => {
  browser.once('error', resolve);
  browser.once('exit', () => resolve(null));
});
let tab;

try {
  const portFile = await waitFor(async () => {
    const status = await Promise.race([browserDone, sleep(1, 'running')]);
    if (status !== 'running') throw status ?? new Error('Chromium exited during launch');
    return textIfPresent(join(home, 'DevToolsActivePort'));
  }, 'Chromium debugger');
  const [port] = portFile.split('\n');
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  tab = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await once(tab, 'open', { signal: AbortSignal.timeout(5000) });
  const command = commands(tab);
  const evaluate = async expression => {
    const response = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  await command('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true
  });
  await command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await command('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: home });
  await command('Page.navigate', { url });

  await waitFor(() => evaluate('document.querySelector("#islandCount")?.textContent === "1"'), 'open leaf sample');
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 390);
  assert.equal(await evaluate('document.querySelector("#cutExport").disabled'), true);
  await evaluate('document.querySelector("[data-tool=bridge]").click()');

  const trace = await evaluate(`(() => {
    const board = document.querySelector('#board');
    return Array.from({length: 5}, (_, i) => {
      const {x,y} = new DOMPoint(5.5 + i,10.5).matrixTransform(board.getScreenCTM());
      return {x,y,id:1};
    });
  })()`);
  assert.ok(trace.every(point => point.x > 0 && point.x < 390 && point.y > 0 && point.y < 844));
  await command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [trace[0]] });
  for (const point of trace.slice(1)) {
    await command('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
  }
  await command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await evaluate('document.querySelector("#islandCount").textContent'), '0');
  assert.equal(await evaluate('document.querySelector("#gapArea").textContent'), '20 mm²');
  assert.equal(await evaluate('document.querySelector("#cutExport").disabled'), false);

  await evaluate('document.querySelector("#undo").click()');
  assert.equal(await evaluate('document.querySelector("#cutExport").disabled'), true);
  await evaluate('document.querySelector("#redo").click()');
  await command('Page.reload');
  await waitFor(() => evaluate('document.querySelector("#notice")?.textContent === "已恢复本机稿件。"'),
    'saved draft after reload');
  assert.equal(await evaluate('document.querySelector("#gapArea").textContent'), '20 mm²');
  await evaluate('document.querySelector("[data-kind=gapRegions]").click()');
  assert.ok(await evaluate('document.querySelector("#focusRegion").getAttribute("d").length > 0'));

  await evaluate('document.querySelector("#cutExport").click()');
  await evaluate('document.querySelector("#proofExport").click()');
  const artifact = async mode => {
    const suffix = '-' + mode + '.svg';
    const name = (await readdir(home)).find(entry => entry.endsWith(suffix));
    return name ? textIfPresent(join(home, name)) : null;
  };
  const cut = await waitFor(() => artifact('cut'), 'cut download');
  const proof = await waitFor(() => artifact('proof'), 'proof download');
  assert.match(cut, /width="56mm" height="40mm" viewBox="0 0 28 20"/);
  assert.match(cut, /id="openings"[^>]+ d="M[^"]+Z"/);
  assert.doesNotMatch(cut, /ink-gaps|detached-paper/);
  assert.match(proof, /id="ink-gaps"[^>]+ d="M5 10 L10 10 L10 11 L5 11 Z"/);
  console.log('390px touch stroke, support gate, undo/redo, saved reload and both SVG downloads verified.');
  await evaluate('document.querySelector(".proof-entry").click()');
  await waitFor(() => evaluate('document.querySelector("#side-a .swatch svg")?.getAttribute("width") === "56mm"'),
    'real draft in proof room');
  assert.match(await evaluate('document.querySelector("#side-a .proof-metrics").textContent'), /20 mm²/);
  await evaluate('document.querySelector("#side-a .keep-run").click()');
  await waitFor(() => evaluate('document.querySelector("#status")?.textContent.includes("已保留试刷")'), 'archived proof');
  await evaluate('document.querySelector("[data-view=variation]").click()');
  await evaluate('document.querySelector("#variation-form button.primary").click()');
  await waitFor(() => evaluate('Boolean(document.querySelector("#strip-output svg[data-variant], #strip-output svg [data-variant]"))'),
    'actual variation strip');
  await evaluate('document.querySelector("#strip-download").click()');
  const strip = await waitFor(() => artifact('swatch-strip'), 'strip SVG download');
  assert.match(strip, /width="210mm" height="297mm"/);
  assert.match(strip, /data-variant="1"/);
  await evaluate('document.querySelector("[data-view=runs]").click()');
  await waitFor(() => evaluate('document.querySelector("#archive tbody button")?.textContent'), 'saved job row');
  await evaluate(`(() => {
    const form = document.querySelector('#run-review');
    form.elements.outcome.value = 'repeat';
    form.elements.comment.value = '减少罩层后试刷。';
    form.querySelector('button').click();
  })()`);
  await waitFor(() => evaluate('document.querySelector("#status")?.textContent.includes("结果已保存")'), 'saved judgement');
  await evaluate('document.querySelector("#run-print").click()');
  const html = await waitFor(async () => {
    const name = (await readdir(home)).find(item => item.endsWith('-handoff.html'));
    return name ? textIfPresent(join(home, name)) : null;
  }, 'handoff HTML download');
  assert.match(html, /减少罩层后试刷/);
  await command('Page.reload');
  await waitFor(() => evaluate('Boolean(document.querySelector("#archive tbody button"))'), 'proof archive reload');
  await evaluate('document.querySelector("[data-view=runs]").click()');
  await evaluate('document.querySelector("#archive tbody button").click()');
  assert.match(await evaluate('document.querySelector("#run-review textarea").value'), /减少罩层/);
  console.log('390px proof mixing, physical sample strip, handoff download and archived state verified.');
} finally {
  tab?.close();
  if (browser.pid && browser.exitCode === null && browser.signalCode === null) browser.kill();
  await browserDone;
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
