// Headless alphaTab corpus check. Reads a newline-separated file list; prints aggregate stats only.
import fs from 'node:fs';
import path from 'node:path';
import * as alphaTab from '@coderline/alphatab';

const listFile = process.argv[2];
const files = fs.readFileSync(listFile, 'utf8').split('\n').filter(Boolean);
const stats = {};
const feat = { bend: 0, vibrato: 0, slide: 0, hammer: 0, palmMute: 0, letRing: 0, dead: 0, ghost: 0, harmonic: 0, finger: 0, tie: 0, grace: 0, whammy: 0, tap: 0 };
const fileFeat = { ...feat };
let totalNotes = 0;
let filesWithGuitar = 0;
const stringCounts = {};
const tunings = {};
const bendTypes = {};
const bendMax = {};
const times = [];
const errors = {};
let sampleBend = null;
const oddByExt = {};
const oddFiles = new Set();
const oddSamples = [];
const pointCounts = {};
let fingerNotes = 0;
let guitarNotes = 0;
let capoFiles = 0;
let repeatFiles = 0;
let tempoChangeFiles = 0;
let keySigFiles = 0;
let chordFiles = 0;

for (const f of files) {
  const ext = path.extname(f).toLowerCase().slice(1);
  stats[ext] ??= { ok: 0, fail: 0 };
  let score;
  const t0 = performance.now();
  try {
    const data = new Uint8Array(fs.readFileSync(f));
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, new alphaTab.Settings());
  } catch (e) {
    stats[ext].fail++;
    const k = `${ext}: ${String(e && e.message ? e.message : e).slice(0, 80)}`;
    errors[k] = (errors[k] || 0) + 1;
    continue;
  }
  times.push(performance.now() - t0);
  stats[ext].ok++;
  const seen = {};
  let hasGuitar = false;
  let hasCapo = false;
  let hasChord = false;
  if (score.masterBars.some((mb) => mb.isRepeatStart || mb.repeatCount > 0 || mb.alternateEndings > 0)) repeatFiles++;
  if (score.masterBars.filter((mb) => mb.tempoAutomations && mb.tempoAutomations.length > 0).length > 1) tempoChangeFiles++;
  if (score.masterBars.some((mb) => mb.keySignature !== 0)) keySigFiles++;
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      if (staff.isPercussion) continue;
      const tuning = staff.stringTuning ? staff.stringTuning.tunings : staff.tuning;
      if (!tuning || tuning.length === 0) continue;
      hasGuitar = true;
      stringCounts[tuning.length] = (stringCounts[tuning.length] || 0) + 1;
      if (tuning.length === 6) {
        const key = Array.from(tuning).join(',');
        tunings[key] = (tunings[key] || 0) + 1;
      }
      if (staff.capo > 0) hasCapo = true;
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            if (beat.graceType && beat.graceType !== 0) seen.grace = (seen.grace || 0) + 1;
            if (beat.hasWhammyBar) seen.whammy = (seen.whammy || 0) + 1;
            if (beat.tap) seen.tap = (seen.tap || 0) + 1;
            if (beat.chordId) hasChord = true;
            for (const note of beat.notes) {
              totalNotes++;
              guitarNotes++;
              if (note.hasBend) {
                seen.bend = (seen.bend || 0) + 1;
                bendTypes[note.bendType] = (bendTypes[note.bendType] || 0) + 1;
                const mx = note.bendPoints ? Math.max(...note.bendPoints.map((p) => p.value)) : -1;
                bendMax[mx] = (bendMax[mx] || 0) + 1;
                if (mx > 12) {
                  oddByExt[ext] = (oddByExt[ext] || 0) + 1;
                  oddFiles.add(f);
                  if (oddSamples.length < 4) oddSamples.push({ ext, type: note.bendType, points: note.bendPoints.map((p) => [p.offset, p.value]) });
                }
                const np = note.bendPoints ? note.bendPoints.length : 0;
                pointCounts[np] = (pointCounts[np] || 0) + 1;
                if (!sampleBend && note.bendPoints && note.bendPoints.length >= 2) {
                  sampleBend = { ext, type: note.bendType, points: note.bendPoints.map((p) => [p.offset, p.value]) };
                }
              }
              if (note.vibrato && note.vibrato !== 0) seen.vibrato = (seen.vibrato || 0) + 1;
              if ((note.slideOutType && note.slideOutType !== 0) || (note.slideInType && note.slideInType !== 0)) seen.slide = (seen.slide || 0) + 1;
              if (note.isHammerPullOrigin) seen.hammer = (seen.hammer || 0) + 1;
              if (note.isPalmMute) seen.palmMute = (seen.palmMute || 0) + 1;
              if (note.isLetRing) seen.letRing = (seen.letRing || 0) + 1;
              if (note.isDead) seen.dead = (seen.dead || 0) + 1;
              if (note.isGhost) seen.ghost = (seen.ghost || 0) + 1;
              if (note.harmonicType && note.harmonicType !== 0) seen.harmonic = (seen.harmonic || 0) + 1;
              if (note.isTieDestination) seen.tie = (seen.tie || 0) + 1;
              if (note.leftHandFinger !== undefined && note.leftHandFinger >= 0) {
                seen.finger = (seen.finger || 0) + 1;
                fingerNotes++;
              }
            }
          }
        }
      }
    }
  }
  if (hasGuitar) filesWithGuitar++;
  if (hasCapo) capoFiles++;
  if (hasChord) chordFiles++;
  for (const k of Object.keys(feat)) {
    if (seen[k]) {
      feat[k] += seen[k];
      fileFeat[k]++;
    }
  }
}

times.sort((a, b) => a - b);
const pct = (p) => (times.length ? times[Math.min(times.length - 1, Math.floor(times.length * p))].toFixed(1) : 'n/a');
const topTunings = Object.entries(tunings).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log(JSON.stringify({
  files: files.length,
  byFormat: stats,
  errors,
  parseMs: { p50: pct(0.5), p95: pct(0.95), max: pct(1) },
  filesWithStringedTrack: filesWithGuitar,
  totalNotes,
  noteCountsByFeature: feat,
  filesContainingFeature: fileFeat,
  notesWithFingering: fingerNotes,
  filesWithCapo: capoFiles,
  filesWithRepeats: repeatFiles,
  filesWithTempoChanges: tempoChangeFiles,
  filesWithKeySignature: keySigFiles,
  filesWithChordDiagrams: chordFiles,
  stavesByStringCount: stringCounts,
  topSixStringTunings: topTunings,
  bendTypes,
  bendMaxQuarterTones: bendMax,
  sampleBend,
  oddBendNotesByExt: oddByExt,
  oddBendFiles: oddFiles.size,
  oddSamples,
  bendPointCounts: pointCounts,
}));
