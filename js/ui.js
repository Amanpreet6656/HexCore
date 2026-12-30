import {
    KEY_ADDR,
    MEMORY_SIZE,
    PALETTE,
    SCREEN_HEIGHT,
    SCREEN_WIDTH,
    VRAM_SIZE,
    VRAM_START,
} from './isa.js';

const HEX_PAGE_SIZE = 256;
const HEX_COLS = 16;
const HEX_ROWS = HEX_PAGE_SIZE / HEX_COLS;

function hex16(value) {
    return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function hex8(value) {
    return (value & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

function parsePaletteRGB(palette) {
    return palette.map((hex) => {
        const clean = hex.replace('#', '');
        return [
            parseInt(clean.slice(0, 2), 16),
            parseInt(clean.slice(2, 4), 16),
            parseInt(clean.slice(4, 6), 16),
        ];
    });
}

export class HexCoreUI {
    constructor() {
        this.statusBadge = document.getElementById('status-badge');
        this.cycleCount = document.getElementById('cycle-count');
        this.lastOp = document.getElementById('last-op');
        this.runLabel = document.getElementById('run-label');
        this.consoleBar = document.getElementById('assembler-output');

        this.regEls = [
            { hex: document.getElementById('reg-a'), dec: document.getElementById('reg-a-dec') },
            { hex: document.getElementById('reg-b'), dec: document.getElementById('reg-b-dec') },
            { hex: document.getElementById('reg-c'), dec: document.getElementById('reg-c-dec') },
            { hex: document.getElementById('reg-d'), dec: document.getElementById('reg-d-dec') },
        ];
        this.regPc = document.getElementById('reg-pc');
        this.regPcDec = document.getElementById('reg-pc-dec');
        this.regSp = document.getElementById('reg-sp');
        this.regSpDec = document.getElementById('reg-sp-dec');

        this.flagZ = document.getElementById('flag-z');
        this.flagC = document.getElementById('flag-c');
        this.keyVal = document.getElementById('key-val');

        this.hexGrid = document.getElementById('hex-grid');
        this.memTabs = Array.from(document.querySelectorAll('.mem-tab'));
        this.pageMode = 'auto';

        this.canvas = document.getElementById('vram-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.imageData = this.ctx.createImageData(SCREEN_WIDTH, SCREEN_HEIGHT);
        this.paletteRGB = parsePaletteRGB(PALETTE);

        this.hexAddrEls = [];
        this.hexCellEls = [];
        this.initHexGrid();
    }

    initHexGrid() {
        const frag = document.createDocumentFragment();
        for (let row = 0; row < HEX_ROWS; row++) {
            const rowEl = document.createElement('div');
            rowEl.className = 'hex-row';

            const addrEl = document.createElement('span');
            addrEl.className = 'hex-addr';
            addrEl.textContent = hex16(row * HEX_COLS);
            rowEl.appendChild(addrEl);
            this.hexAddrEls.push(addrEl);

            const bytesEl = document.createElement('div');
            bytesEl.className = 'hex-bytes';

            for (let col = 0; col < HEX_COLS; col++) {
                const cell = document.createElement('span');
                cell.className = 'hex-cell';
                cell.textContent = '00';
                bytesEl.appendChild(cell);
                this.hexCellEls.push(cell);
            }

            rowEl.appendChild(bytesEl);
            frag.appendChild(rowEl);
        }
        this.hexGrid.innerHTML = '';
        this.hexGrid.appendChild(frag);
    }

    setPageMode(mode) {
        this.pageMode = mode;
        for (const tab of this.memTabs) {
            tab.classList.toggle('active', tab.dataset.page === mode);
        }
    }

    getPageStart(pc) {
        if (this.pageMode === 'auto') {
            return Math.min(pc & 0xff00, MEMORY_SIZE - HEX_PAGE_SIZE);
        }
        const parsed = parseInt(this.pageMode, 16);
        if (Number.isNaN(parsed)) return 0;
        return Math.min(Math.max(0, parsed & 0xfff0), MEMORY_SIZE - HEX_PAGE_SIZE);
    }

    setConsole(message, kind = 'neutral') {
        this.consoleBar.textContent = message;
        this.consoleBar.classList.remove('is-ok', 'is-err');
        if (kind === 'ok') this.consoleBar.classList.add('is-ok');
        if (kind === 'err') this.consoleBar.classList.add('is-err');
    }

    setRunButton(isRunning) {
        this.runLabel.textContent = isRunning ? 'Pause' : 'Run';
    }

    renderStatus(cpu, isRunning) {
        this.statusBadge.className = 'badge';
        if (cpu.error) {
            this.statusBadge.textContent = 'ERROR';
            this.statusBadge.classList.add('badge-err');
        } else if (cpu.halted) {
            this.statusBadge.textContent = 'HALTED';
            this.statusBadge.classList.add('badge-halt');
        } else if (isRunning) {
            this.statusBadge.textContent = 'RUNNING';
            this.statusBadge.classList.add('badge-run');
        } else {
            this.statusBadge.textContent = 'READY';
            this.statusBadge.classList.add('badge-idle');
        }

        this.cycleCount.textContent = cpu.cycles.toLocaleString();
        this.lastOp.textContent = cpu.lastInstruction;
    }

    renderRegisters(cpu) {
        for (let i = 0; i < 4; i++) {
            const val = cpu.regs[i];
            const el = this.regEls[i];
            const nextHex = hex16(val);
            const nextDec = String(val);
            if (el.hex.textContent !== nextHex) el.hex.textContent = nextHex;
            if (el.dec.textContent !== nextDec) el.dec.textContent = nextDec;
        }

        const pcHex = hex16(cpu.pc);
        const pcDec = String(cpu.pc);
        if (this.regPc.textContent !== pcHex) this.regPc.textContent = pcHex;
        if (this.regPcDec.textContent !== pcDec) this.regPcDec.textContent = pcDec;

        const spHex = hex16(cpu.sp);
        const spDec = String(cpu.sp);
        if (this.regSp.textContent !== spHex) this.regSp.textContent = spHex;
        if (this.regSpDec.textContent !== spDec) this.regSpDec.textContent = spDec;

        this.flagZ.textContent = cpu.flags.Z ? '1' : '0';
        this.flagZ.classList.toggle('is-on', cpu.flags.Z);

        this.flagC.textContent = cpu.flags.C ? '1' : '0';
        this.flagC.classList.toggle('is-on', cpu.flags.C);

        const keyHex = `0x${hex8(cpu.memory[KEY_ADDR])}`;
        if (this.keyVal.textContent !== keyHex) this.keyVal.textContent = keyHex;
    }

    renderHexGrid(cpu) {
        const pageStart = this.getPageStart(cpu.pc);
        const mem = cpu.memory;
        const pc = cpu.pc & 0x0fff;

        for (let row = 0; row < HEX_ROWS; row++) {
            const rowAddr = pageStart + row * HEX_COLS;
            const addrText = hex16(rowAddr);
            if (this.hexAddrEls[row].textContent !== addrText) {
                this.hexAddrEls[row].textContent = addrText;
            }

            const baseIdx = row * HEX_COLS;
            for (let col = 0; col < HEX_COLS; col++) {
                const addr = rowAddr + col;
                const val = mem[addr];
                const cell = this.hexCellEls[baseIdx + col];
                const text = hex8(val);

                if (cell.textContent !== text) {
                    cell.textContent = text;
                }
                const isNonZero = val !== 0;
                const isPc = addr === pc;
                cell.classList.toggle('nonzero', isNonZero);
                cell.classList.toggle('active-pc', isPc);
            }
        }
    }

    renderVRAM(cpu) {
        const mem = cpu.memory;
        const pixels = this.imageData.data;
        const palette = this.paletteRGB;

        for (let i = 0; i < VRAM_SIZE; i++) {
            const colorIdx = mem[VRAM_START + i] & 0x0f;
            const rgb = palette[colorIdx];
            const offset = i * 4;
            pixels[offset] = rgb[0];
            pixels[offset + 1] = rgb[1];
            pixels[offset + 2] = rgb[2];
            pixels[offset + 3] = 255;
        }

        this.ctx.putImageData(this.imageData, 0, 0);
    }

    render(cpu, isRunning = false) {
        this.renderStatus(cpu, isRunning);
        this.renderRegisters(cpu);
        this.renderHexGrid(cpu);
        this.renderVRAM(cpu);
    }
}
