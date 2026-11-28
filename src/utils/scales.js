// Musical scales as semitone offsets from root.
export const SCALES = {
  pentatonic: { name: 'Pentatonic', intervals: [0, 2, 4, 7, 9] },
  major: { name: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: 'Minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  dorian: { name: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  lydian: { name: 'Lydian', intervals: [0, 2, 4, 6, 7, 9, 11] },
};

export const ROOT_NOTES = {
  C: 60, 'C#': 61, D: 62, Eb: 63, E: 64, F: 65, 'F#': 66, G: 67, Ab: 68, A: 69, Bb: 70, B: 71
};

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function scaleNote(scaleName, rootMidi, degree, octaveOffset = 0) {
  const scale = SCALES[scaleName] || SCALES.pentatonic;
  const intervals = scale.intervals;
  const len = intervals.length;
  const idx = ((degree % len) + len) % len;
  const oct = Math.floor(degree / len) + octaveOffset;
  return rootMidi + intervals[idx] + oct * 12;
}

export function scaleFreq(scaleName, rootMidi, degree, octaveOffset = 0) {
  return midiToFreq(scaleNote(scaleName, rootMidi, degree, octaveOffset));
}

export function noteNameFromMidi(midi) {
  const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const n = Math.round(midi);
  return names[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
}
