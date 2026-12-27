/**
 * @file Remote build sandbox client.
 *
 * Java, Go and npm cannot run in the browser, so those commands are sent to
 * the Cloudflare sandbox in terminal/runtime. The workspace files are sent
 * with every command and any files the command creates are copied back.
 */
const REMOTE_COMMANDS = new Set([
  'java', 'javac', 'jar', 'go', 'gofmt', 'npm', 'npx', 'pnpm', 'yarn', 'corepack',
]);
const REMOTE_TIMEOUT_MS = 120000;
// Waits before each retry of a 503 "sandbox is starting" reply. A cold
// rollout or a full pool (3 containers) usually clears within ~20 seconds.
const REMOTE_RETRY_DELAYS_MS = [2000, 4000, 8000, 8000];
const remoteRuntime = {
  sessionId: '',
  announced: false,
  packagesInstalled: false,
  retryDelaysMs: REMOTE_RETRY_DELAYS_MS,
  // { controller } while a command is in flight, so Ctrl+C can abort it.
  active: null,
};

function getRemoteRuntimeUrl() {
  const meta = document.querySelector('meta[name="terminal-runtime-url"]');
  const candidate = meta ? meta.content.trim() : '';
  if (!candidate) return '';
  try {
    const url = new URL(candidate);
    // https only; plain http is allowed for a local `wrangler dev` runtime.
    const loopback = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !loopback) return '';
    return url.origin;
  } catch {
    return '';
  }
}

function getRemoteSessionId() {
  if (remoteRuntime.sessionId) return remoteRuntime.sessionId;
  let id = '';
  try {
    id = window.sessionStorage.getItem('cm_terminal_runtime_session') || '';
  } catch {
    id = '';
  }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    const bytes = new Uint8Array(18);
    window.crypto.getRandomValues(bytes);
    id = Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 32);
    try {
      window.sessionStorage.setItem('cm_terminal_runtime_session', id);
    } catch {
      // Session storage can be blocked; the id then lives for this page only.
    }
  }
  remoteRuntime.sessionId = id;
  return id;
}

/** True when a command line must run in the sandbox instead of the browser. */
function needsRemoteRuntime(line) {
  const segments = String(line).split(/&&|\|\||;|\|/);
  return segments.some((segment) => {
    const [first, ...rest] = segment.trim().split(/\s+/);
    if (REMOTE_COMMANDS.has(first)) return true;
    // Plain `node file.js` stays in the browser until npm packages exist.
    return first === 'node' && (remoteRuntime.packagesInstalled || rest.length !== 1 || !rest[0].endsWith('.js'));
  });
}

function collectRemoteFiles() {
  const files = {};
  Object.entries(mockState.files).forEach(([name, content]) => {
    if (typeof content === 'string' && content.length <= 256 * 1024) files[name] = content;
  });
  return files;
}

/**
 * Rewrites one dim status line in place with the elapsed time, so learners
 * can see a slow Java, Go or npm command is still going.
 */
function startRemoteProgress(label) {
  const startedAt = Date.now();
  let text = label;
  const render = () => {
    const seconds = Math.floor((Date.now() - startedAt) / 1000);
    mockWrite(`\r\x1b[2K\x1b[2m${text} ${seconds}s  (Ctrl+C stops waiting)\x1b[0m`);
  };
  render();
  const timer = setInterval(render, 1000);
  return {
    update(nextText) {
      text = nextText;
      render();
    },
    stop() {
      clearInterval(timer);
      mockWrite('\r\x1b[2K');
    },
  };
}

/** Resolves after `ms`, or early with false when the signal aborts. */
function waitForRetry(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Ctrl+C while a sandbox command is in flight. Returns true when there was
 * one to stop, so the shell knows the keypress was handled.
 */
function cancelRemoteCommand() {
  if (!remoteRuntime.active) return false;
  remoteRuntime.active.controller.abort();
  return true;
}

/**
 * The Worker answers 503 "sandbox is starting" only when the container never
 * took the request, so the command did not run and is safe to send again.
 * Every other failure may have run it and is never retried.
 */
function isSandboxStarting(response, result) {
  return response.status === 503 && Boolean(result) && /sandbox is starting/i.test(String(result.error || ''));
}

async function postRemoteCommand(base, line, signal) {
  const response = await fetch(`${base}/v1/exec`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: getRemoteSessionId(),
      command: line,
      files: collectRemoteFiles(),
      timeoutMs: REMOTE_TIMEOUT_MS,
    }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  let result = null;
  try {
    result = await response.json();
  } catch {
    result = null;
  }
  return { response, result };
}

/**
 * Runs one command line in the sandbox and prints its output. Resolves with
 * the Worker's result ({ exitCode, timedOut, ... }) when the command ran, or
 * undefined when it did not (not configured, unreachable, error, Ctrl+C).
 */
async function runRemoteCommand(line) {
  const base = getRemoteRuntimeUrl();
  if (!base) {
    mockWriteLine('The build sandbox is not configured for this deployment, so java, go and npm are unavailable here.');
    return;
  }
  if (!remoteRuntime.announced) {
    remoteRuntime.announced = true;
    mockWriteLine('\x1b[2mStarting your build sandbox...\x1b[0m');
  }

  const controller = new AbortController();
  const active = { controller };
  remoteRuntime.active = active;
  const commandName = String(line).trim().split(/\s+/)[0];
  const progress = startRemoteProgress(`Running ${commandName}...`);
  const delays = remoteRuntime.retryDelaysMs;
  let response;
  let result = null;
  let stoppedWhile = '';

  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        ({ response, result } = await postRemoteCommand(base, line, controller.signal));
      } catch {
        if (controller.signal.aborted) {
          stoppedWhile = 'running';
          break;
        }
        progress.stop();
        mockWriteLine('bash: the build sandbox is unreachable. Check your connection and try again.');
        return;
      }
      if (!isSandboxStarting(response, result) || attempt >= delays.length) break;

      const delay = delays[attempt];
      progress.update(`Sandbox is starting, retrying in ${Math.round(delay / 1000)}s (retry ${attempt + 1} of ${delays.length})...`);
      // eslint-disable-next-line no-await-in-loop
      const waited = await waitForRetry(delay, controller.signal);
      if (!waited) {
        stoppedWhile = 'waiting';
        break;
      }
      progress.update(`Running ${commandName}...`);
    }
  } finally {
    if (remoteRuntime.active === active) remoteRuntime.active = null;
  }
  progress.stop();

  if (stoppedWhile === 'waiting') {
    mockWriteLine('^C');
    mockWriteLine('Stopped waiting for the build sandbox. The command was not run.');
    return;
  }
  if (stoppedWhile === 'running') {
    mockWriteLine('^C');
    mockWriteLine('Stopped waiting. The command may still finish in the sandbox, but its output and files will not be copied back.');
    return;
  }

  if (isSandboxStarting(response, result)) {
    mockWriteLine(`bash: the build sandbox is still starting after ${delays.length + 1} tries. The command was not run. Wait a minute, then run it again.`);
    return;
  }
  if (!response.ok || !result) {
    const reason = (result && result.error) || `status ${response.status}`;
    mockWriteLine(`bash: build sandbox error: ${reason}`);
    return;
  }

  // eslint-disable-next-line no-control-regex
  const controlCharacters = /[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f-\x9f]/g;
  const output = String(result.output || '').replace(controlCharacters, '');
  if (output) mockWrite(`${output.replace(/\r?\n/g, '\r\n')}${output.endsWith('\n') ? '' : '\r\n'}`);
  if (result.timedOut) mockWriteLine(`[command timed out after ${REMOTE_TIMEOUT_MS / 1000}s]`);

  Object.entries(result.files || {}).forEach(([path, content]) => setMockFile(path, content));
  (result.deleted || []).forEach((path) => {
    delete mockState.files[normalizeMockPath(path)];
  });
  if (/\b(npm|pnpm|yarn)\s+(install|i|add|ci)\b/.test(line) && result.exitCode === 0) {
    remoteRuntime.packagesInstalled = true;
  }
  syncWorkspaceFiles();
  return result;
}
