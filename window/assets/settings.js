/*
 * YEH FILE KYA KARTI HAI: Desktop app ki settings wali window ka kaam: server ka address, printer,
 *   sync aur update.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - fill: printers ki list dropdown mein bharta hai
 * - showStations: har kitchen station ke liye printer chunne ki jagah banata hai
 * - testPrint: test parchi print karta hai
 * - showStatus: online, offline ya sync ka haal dikhata hai
 * - showUpdate: naye version ka haal aur button dikhata hai
 * - cleanError: error ka message saaf karta hai
 * - init: window khulte hi saved settings bharta hai
 */

const form = document.getElementById('form');
const errorBox = document.getElementById('error');

function fill(select, printers, value, none = 'Windows default printer') {
  select.innerHTML = '';
  const options = [['', none], ...printers.map((p) => [p, p])];
  for (const [v, text] of options) select.add(new Option(text, v, false, v === value));
}

// one printer per kitchen station, once the POS has told us their names
function showStations(config, printers) {
  const box = document.getElementById('stations');
  box.innerHTML = '';
  for (const station of config.stations) {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('label');
    label.textContent = `KOT · ${station}`;
    const select = document.createElement('select');
    select.dataset.station = station;
    const own = Object.hasOwn(config.stationPrinters, station)
      ? config.stationPrinters[station]
      : '';
    fill(select, printers, own, 'Same as kitchen tickets');
    label.append(select);
    const test = document.createElement('button');
    test.type = 'button';
    test.textContent = 'Test';
    test.onclick = () => testPrint('kot', station);
    row.append(label, test);
    box.append(row);
  }
}

async function testPrint(kind, station) {
  errorBox.textContent = '';
  try {
    await window.rizzoto.testPrint(kind, station);
  } catch {
    errorBox.textContent = 'Could not print. Check the printer is on and connected.';
  }
}

function showStatus(status) {
  if (!status) return;
  document.getElementById('status').hidden = false;
  document.getElementById('dot').className = `dot ${status.mode}`;
  const mode = { online: 'Online', offline: 'Offline', syncing: 'Syncing' }[status.mode];
  const till = status.till ? ` · till ${status.till.code}` : ' · not set up as a till yet';
  const pending = status.pending ? ` · ${status.pending} waiting to sync` : '';
  document.getElementById('mode').textContent = mode + till + pending;

  const addresses = document.getElementById('addresses');
  addresses.innerHTML = '';
  const list = status.addresses.length ? status.addresses : [status.localOrigin];
  for (const a of list) {
    const code = document.createElement('code');
    code.textContent = `${a}/pos`;
    addresses.append(code, document.createElement('br'));
  }

  const failed = document.getElementById('failed');
  failed.innerHTML = '';
  document.getElementById('failedBox').hidden = !status.failed.length;
  for (const f of status.failed) {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = f.label;
    const why = document.createElement('small');
    why.textContent = f.error || '';
    text.append(why);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Try again';
    retry.onclick = () => window.rizzoto.retry(f.seq);
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss';
    dismiss.onclick = () => window.rizzoto.dismiss(f.seq);
    li.append(text, retry, dismiss);
    failed.append(li);
  }
}

let version = '';

function showUpdate(update, enabled = true) {
  const text = document.getElementById('updateText');
  const button = document.getElementById('updateButton');
  button.hidden = !enabled;
  button.disabled = false;
  button.textContent = 'Check now';
  button.dataset.action = 'check';

  if (!enabled) {
    text.textContent = `Version ${version} · updates are off in this build`;
    return;
  }
  switch (update.state) {
    case 'checking':
      text.textContent = `Version ${version} · checking for updates…`;
      button.disabled = true;
      break;
    case 'downloading':
      text.textContent = `Downloading ${update.version} · ${update.percent}%`;
      button.disabled = true;
      break;
    case 'ready':
      text.textContent = `${update.version} is ready · installs on the next start`;
      button.textContent = 'Restart to update';
      button.dataset.action = 'install';
      break;
    case 'error':
      text.textContent = `Version ${version} · couldn't check for updates`;
      break;
    default:
      text.textContent = `Version ${version} · up to date`;
  }
}

document.getElementById('updateButton').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (button.dataset.action === 'install') return window.rizzoto.installUpdate();
  button.disabled = true;
  showUpdate(await window.rizzoto.checkUpdate());
});

const cleanError = (err) =>
  String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

async function init() {
  const { config, status, update, updates, version: current } = await window.rizzoto.load();
  version = current;
  showUpdate(update, updates);
  form.cloudUrl.value = config.cloudUrl;
  form.port.value = config.port;
  form.tlsCertPath.value = config.tlsCertPath;
  form.tlsKeyPath.value = config.tlsKeyPath;
  form.startWithWindows.checked = config.startWithWindows;
  const printers = await window.rizzoto.printers().catch(() => []);
  fill(form.billPrinter, printers, config.billPrinter);
  fill(form.kotPrinter, printers, config.kotPrinter);
  showStations(config, printers);
  if (!config.cloudUrl) document.getElementById('save').textContent = 'Save and open POS';
  showStatus(status);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.textContent = '';
  const save = document.getElementById('save');
  save.disabled = true;
  try {
    const status = await window.rizzoto.save({
      cloudUrl: form.cloudUrl.value,
      port: Number(form.port.value),
      tlsCertPath: form.tlsCertPath.value.trim(),
      tlsKeyPath: form.tlsKeyPath.value.trim(),
      billPrinter: form.billPrinter.value,
      kotPrinter: form.kotPrinter.value,
      stationPrinters: Object.fromEntries(
        [...document.querySelectorAll('[data-station]')]
          .filter((s) => s.value)
          .map((s) => [s.dataset.station, s.value]),
      ),
      startWithWindows: form.startWithWindows.checked,
    });
    showStatus(status);
    save.textContent = 'Saved';
    setTimeout(() => (save.textContent = 'Save'), 1500);
  } catch (err) {
    errorBox.textContent = cleanError(err);
  } finally {
    save.disabled = false;
  }
});

for (const button of document.querySelectorAll('[data-test]')) {
  button.addEventListener('click', () => testPrint(button.dataset.test));
}

document.getElementById('sync').addEventListener('click', async (event) => {
  event.target.disabled = true;
  showStatus(await window.rizzoto.syncNow());
  event.target.disabled = false;
});

window.rizzoto.onStatus(showStatus);
window.rizzoto.onUpdate((update) => showUpdate(update));
init();
