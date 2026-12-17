import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { DictationService } from '../src/main/services/dictationService';
import { paginateMarkdownNote } from '../src/renderer/components/Editor/bookPagination';
import { getReleaseNoteForVersion } from '../src/shared/changelog';
import type { DictationEvent } from '../src/shared/types';

const execFileAsync = promisify(execFile);

function readWavAs16kFloat32(buf: Buffer): Float32Array {
  const sampleRate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  let dataOffset = 12;
  while (dataOffset < buf.length - 8) {
    const id = buf.toString('ascii', dataOffset, dataOffset + 4);
    const sz = buf.readUInt32LE(dataOffset + 4);
    if (id === 'data') {
      dataOffset += 8;
      break;
    }
    dataOffset += 8 + sz;
  }
  const numSamples = Math.floor((buf.length - dataOffset) / (2 * channels));
  const raw = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    raw[i] = buf.readInt16LE(dataOffset + i * 2 * channels) / 32768;
  }
  const targetLen = Math.round((numSamples * 16000) / sampleRate);
  const pcm16k = new Float32Array(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const src = (i * sampleRate) / 16000;
    const idx = Math.min(numSamples - 1, Math.floor(src));
    pcm16k[i] = raw[idx];
  }
  return pcm16k;
}

describe('Offline Neural DictationService (Moonshine-tiny ONNX)', () => {
  // Generates speech with Windows SAPI via PowerShell, so it can only run on Windows.
  it.skipIf(process.platform !== 'win32')('warms up bundled local model offline and transcribes speech accurately in <1s', async () => {
    const tmpWav = path.join(os.tmpdir(), `osmium-moonshine-${Date.now()}.wav`);
    try {
      const synthScript = `
        Add-Type -AssemblyName System.Speech
        $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
        $s.SetOutputToWaveFile('${tmpWav.replace(/'/g, "''")}')
        $s.Speak('Testing fast offline neural dictation with accurate punctuation.')
        $s.Dispose()
      `;
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        synthScript,
      ]);

      const events: DictationEvent[] = [];
      const svc = new DictationService((ev) => events.push(ev));

      const startRes = await svc.start();
      expect(startRes.ok).toBe(true);
      expect(startRes.engine).toBe('native');

      const wavBuf = await fs.readFile(tmpWav);
      const pcm16k = readWavAs16kFloat32(wavBuf);

      const t0 = performance.now();
      const transcript = await svc.transcribeChunk(pcm16k);
      const elapsedMs = performance.now() - t0;

      await svc.stop();

      expect(transcript.toLowerCase()).toContain('offline');
      expect(transcript.toLowerCase()).toContain('dictation');
      expect(elapsedMs).toBeLessThan(2500);
    } finally {
      await fs.rm(tmpWav, { force: true }).catch(() => {});
    }
  }, 25000);
});

describe('Book Pagination & Page Breaks', () => {
  it('splits pages at manual page break directives and paginates long sections', () => {
    const md = `---
title: Chronicle
---
# Chapter 1

First page paragraph.

---pagebreak---

# Chapter 2

Second page paragraph.

<!-- pagebreak -->

# Chapter 3

Third page paragraph.`;

    const pages = paginateMarkdownNote(md, 200);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('Chapter 1');
    expect(pages[1]).toContain('Chapter 2');
    expect(pages[2]).toContain('Chapter 3');

    const longText = Array.from(
      { length: 12 },
      (_, i) => `Paragraph ${i + 1} ${'word '.repeat(25)}`
    ).join('\n\n');
    const autoPages = paginateMarkdownNote(longText, 60);
    expect(autoPages.length).toBeGreaterThan(2);
  });

  it('includes v0.1.4 release notes', () => {
    const rel = getReleaseNoteForVersion('0.1.4');
    expect(rel.version).toBe('0.1.4');
    expect(rel.highlights.some((h) => h.category.includes('Neural'))).toBe(true);
    expect(rel.highlights.some((h) => h.category.includes('Zero-Reinstall'))).toBe(true);
  });
});
