import { assemble } from './assembler.js';
import { CPU } from './cpu.js';
import { KEY_ADDR } from './isa.js';
import { PRESETS } from './presets.js';
import { runSelfTests } from './tests.js';
import { HexCoreUI } from './ui.js';

const KEY_MAP = {
    ArrowUp: 1,
    KeyW: 1,
    ArrowRight: 2,
    KeyD: 2,
    ArrowDown: 3,
    KeyS: 3,
    ArrowLeft: 4,
    KeyA: 4,
    Space: 5,
};

function sliderToHz(value) {
    const v = Number(value);
    if (v <= 50) {
        return Math.max(1, Math.round(Math.pow(10, (v / 50) * 3)));
    }
    return Math.round(Math.pow(10, 3 + ((v - 50) / 50) * 2));
}

function encodeCodeToHash(code) {
    const bytes = new TextEncoder().encode(code);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeCodeFromHash() {
    const hash = window.location.hash;
    if (!hash || !hash.startsWith('#code=')) return null;
    try {
        let b64 = hash.slice(6).replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) b64 += '=';
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder().decode(bytes);
    } catch {
        return null;
    }
}

const cpu = new CPU();
const ui = new HexCoreUI();

const editor = document.getElementById('code-editor');
const presetSelect = document.getElementById('preset-select');
const btnAssemble = document.getElementById('btn-assemble');
const btnRun = document.getElementById('btn-run');
const btnStep = document.getElementById('btn-step');
const btnReset = document.getElementById('btn-reset');
const btnTests = document.getElementById('btn-tests');
const btnShare = document.getElementById('btn-share');
const btnDocs = document.getElementById('btn-docs');
const btnCloseDocs = document.getElementById('btn-close-docs');
const docsDrawer = document.getElementById('docs-drawer');
const clockSlider = document.getElementById('clock-slider');
const clockReadout = document.getElementById('clock-readout');

let programBytes = new Uint8Array(0);
let isRunning = false;
let rafId = null;
let lastFrameTime = 0;
let cycleAccumulator = 0;
let clockHz = 60000;

function updateClockFromSlider() {
    clockHz = sliderToHz(clockSlider.value);
    clockReadout.textContent = `${clockHz.toLocaleString()} Hz`;
}

function stopLoop() {
    isRunning = false;
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    cycleAccumulator = 0;
    ui.setRunButton(false);
    ui.render(cpu, false);
}

function tick(now) {
    if (!isRunning) return;

    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    cycleAccumulator += clockHz * dt;
    const cyclesToRun = Math.floor(cycleAccumulator);
    cycleAccumulator -= cyclesToRun;

    if (cyclesToRun > 0) {
        cpu.run(cyclesToRun);
    }

    if (cpu.halted) {
        stopLoop();
        if (cpu.error) {
            ui.setConsole(`Runtime error: ${cpu.error}`, 'err');
        } else {
            ui.setConsole(`Program halted after ${cpu.cycles.toLocaleString()} cycles.`, 'ok');
        }
        return;
    }

    ui.render(cpu, true);
    rafId = requestAnimationFrame(tick);
}

function startLoop() {
    if (programBytes.length === 0 && !assembleCurrent()) {
        return;
    }
    if (cpu.halted) {
        cpu.loadProgram(programBytes);
    }
    if (isRunning) return;

    isRunning = true;
    lastFrameTime = performance.now();
    cycleAccumulator = 0;
    ui.setRunButton(true);
    ui.render(cpu, true);
    rafId = requestAnimationFrame(tick);
}

function assembleCurrent() {
    stopLoop();
    try {
        const result = assemble(editor.value);
        programBytes = result.bytes;
        cpu.loadProgram(programBytes);
        const labelCount = Object.keys(result.labels).length;
        ui.setConsole(
            `Assembled ${programBytes.length} bytes (${labelCount} labels). Ready at 0x0000.`,
            'ok'
        );
        ui.render(cpu, false);
        return true;
    } catch (err) {
        const message = err.errors && err.errors.length > 1
            ? `${err.errors[0]} (+${err.errors.length - 1} more)`
            : err.message;
        ui.setConsole(`Assembler error: ${message}`, 'err');
        ui.render(cpu, false);
        return false;
    }
}

function stepOnce() {
    if (isRunning) {
        stopLoop();
    }
    if (programBytes.length === 0 && !assembleCurrent()) {
        return;
    }
    if (cpu.halted) {
        ui.setConsole('CPU is halted. Press Reset or Assemble to restart.', 'neutral');
        return;
    }
    cpu.step();
    if (cpu.error) {
        ui.setConsole(`Runtime error: ${cpu.error}`, 'err');
    } else if (cpu.halted) {
        ui.setConsole(`Program halted after ${cpu.cycles.toLocaleString()} cycles.`, 'ok');
    }
    ui.render(cpu, false);
}

function resetCPU() {
    stopLoop();
    if (programBytes.length > 0) {
        cpu.loadProgram(programBytes);
        ui.setConsole(`Reset complete. ${programBytes.length} bytes reloaded at 0x0000.`, 'ok');
    } else {
        cpu.reset();
        ui.setConsole('CPU reset.', 'neutral');
    }
    ui.render(cpu, false);
}

function writeKey(code) {
    cpu.memory[KEY_ADDR] = code & 0xff;
    ui.renderRegisters(cpu);
}

// Wire controls
btnAssemble.addEventListener('click', assembleCurrent);

btnRun.addEventListener('click', () => {
    if (isRunning) {
        stopLoop();
        ui.setConsole(`Paused at PC 0x${cpu.pc.toString(16).toUpperCase().padStart(4, '0')}.`, 'neutral');
    } else {
        startLoop();
    }
});

btnStep.addEventListener('click', stepOnce);
btnReset.addEventListener('click', resetCPU);

presetSelect.addEventListener('change', () => {
    const key = presetSelect.value;
    if (Object.prototype.hasOwnProperty.call(PRESETS, key)) {
        editor.value = PRESETS[key];
        assembleCurrent();
    }
});

clockSlider.addEventListener('input', updateClockFromSlider);

for (const tab of ui.memTabs) {
    tab.addEventListener('click', () => {
        ui.setPageMode(tab.dataset.page);
        ui.renderHexGrid(cpu);
    });
}

btnTests.addEventListener('click', () => {
    const summary = runSelfTests();
    if (summary.failed === 0) {
        ui.setConsole(`Self-test passed: ${summary.passed}/${summary.total} checks OK.`, 'ok');
    } else {
        const firstFail = summary.results.find((r) => !r.ok);
        ui.setConsole(
            `Self-test failed: ${summary.passed}/${summary.total} passed. First failure [${firstFail.name}]: ${firstFail.detail}`,
            'err'
        );
    }
});

btnShare.addEventListener('click', async () => {
    const encoded = encodeCodeToHash(editor.value);
    const url = `${window.location.origin}${window.location.pathname}#code=${encoded}`;
    try {
        window.history.replaceState(null, '', `#code=${encoded}`);
    } catch {
        // Ignore history restrictions on non-standard origins
    }

    try {
        await navigator.clipboard.writeText(url);
        ui.setConsole('Shareable URL copied to clipboard!', 'ok');
    } catch {
        ui.setConsole('Share URL updated in address bar (copy from browser).', 'ok');
    }
});

btnDocs.addEventListener('click', () => {
    docsDrawer.classList.toggle('hidden');
});

btnCloseDocs.addEventListener('click', () => {
    docsDrawer.classList.add('hidden');
});

// Keyboard & on-screen D-pad input
window.addEventListener('keydown', (event) => {
    const tag = event.target.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') {
        if (event.target === editor && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            assembleCurrent();
        }
        return;
    }

    if (event.key === 'Escape' && !docsDrawer.classList.contains('hidden')) {
        docsDrawer.classList.add('hidden');
        return;
    }

    const mapped = KEY_MAP[event.code];
    if (mapped !== undefined) {
        event.preventDefault();
        writeKey(mapped);
    }
});

const virtualKeys = document.querySelectorAll('[data-key]');
for (const btn of virtualKeys) {
    const keyVal = Number(btn.dataset.key);
    btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        writeKey(keyVal);
    });
    btn.addEventListener('click', (e) => {
        // Support keyboard activation (Enter/Space on focused button)
        if (e.detail === 0) writeKey(keyVal);
    });
}

// Initialize app state
// Match initial 60,000 Hz speed on the 1 Hz - 1 kHz - 100 kHz logarithmic slider
clockSlider.value = '95';
updateClockFromSlider();

const sharedCode = decodeCodeFromHash();
if (sharedCode !== null) {
    editor.value = sharedCode;
} else {
    editor.value = PRESETS[presetSelect.value] || PRESETS.matrix;
}

assembleCurrent();
