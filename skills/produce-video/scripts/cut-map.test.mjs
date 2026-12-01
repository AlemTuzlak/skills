import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseTime,
  seamsFromCuts,
  toCutTime,
  toSourceTime,
} from './cut-map.mjs'

// A 60 s de-silenced video with 2 cuts (10 to 15 and 30 to 32.5). The parts
// that stay, and where each part is on the 52.5 s cut video:
//   de-silenced 0 to 10      is cut video 0 to 10
//   de-silenced 15 to 30     is cut video 10 to 25
//   de-silenced 32.5 to 60   is cut video 25 to 52.5
const CUTS = [
  [10, 15],
  [30, 32.5],
]
const TOTAL = 60

test('a cut at 0: the cut video starts at the end of the cut', () => {
  const cuts = [[0, 5]]
  assert.deepEqual(seamsFromCuts(cuts, 20), [
    { index: 1, at: 0, removed: [0, 5] },
  ])
  assert.equal(toCutTime(12, cuts, 20), 7)
  assert.equal(toSourceTime(0, cuts, 20), 5)
})

test('a cut at the end: the cut video ends where the cut starts', () => {
  const cuts = [[15, 20]]
  assert.deepEqual(seamsFromCuts(cuts, 20), [
    { index: 1, at: 15, removed: [15, 20] },
  ])
  assert.equal(toCutTime(20, cuts, 20), 15)
  assert.equal(toSourceTime(15, cuts, 20), 20)
})

test('seamsFromCuts gives one seam per cut, in time order, on the cut video', () => {
  const unsorted = [
    [30, 32.5],
    [10, 15],
  ]
  assert.deepEqual(seamsFromCuts(unsorted, TOTAL), [
    { index: 1, at: 10, removed: [10, 15] },
    { index: 2, at: 25, removed: [30, 32.5] },
  ])
})

test('overlapping cuts merge into one seam', () => {
  // 12 to 20 overlaps 10 to 15, and 16 to 18 is inside 12 to 20.
  const overlapping = [
    [12, 20],
    [10, 15],
    [16, 18],
  ]
  assert.deepEqual(seamsFromCuts(overlapping, TOTAL), [
    { index: 1, at: 10, removed: [10, 20] },
  ])
})

test('toCutTime gives null inside a removed span', () => {
  assert.equal(toCutTime(12.5, CUTS, TOTAL), null)
  assert.equal(toCutTime(31, CUTS, TOTAL), null)
})

test('toCutTime maps both edges of a removed span to its seam', () => {
  assert.equal(toCutTime(30, CUTS, TOTAL), 25)
  assert.equal(toCutTime(32.5, CUTS, TOTAL), 25)
})

test('toSourceTime at the exact seam gives the end of the removed span', () => {
  assert.equal(toSourceTime(10, CUTS, TOTAL), 15)
  assert.equal(toSourceTime(25, CUTS, TOTAL), 32.5)
})

test('times outside the cuts map there and back (round trip)', () => {
  // [de-silenced time, cut video time]
  const pairs = [
    [4, 4],
    [17.5, 12.5],
    [29.75, 24.75],
    [40, 32.5],
    [60, 52.5],
  ]
  for (const [source, cut] of pairs) {
    assert.equal(toCutTime(source, CUTS, TOTAL), cut)
    assert.equal(toSourceTime(cut, CUTS, TOTAL), source)
  }
})

test('a time outside the video throws a RangeError', () => {
  assert.throws(() => toCutTime(60.5, CUTS, TOTAL), {
    name: 'RangeError',
    message: 'time 60.5 is outside the de-silenced video (0 to 60)',
  })
  assert.throws(() => toSourceTime(53, CUTS, TOTAL), {
    name: 'RangeError',
    message: 'time 53 is outside the cut video (0 to 52.5)',
  })
})

test('parseTime reads seconds, MM:SS(.s) and H:MM:SS(.s)', () => {
  assert.equal(parseTime('83.2'), 83.2)
  assert.equal(parseTime('01:23.2'), 83.2)
  assert.equal(parseTime('1:02:03.5'), 3723.5)
})

test('parseTime throws on a bad time', () => {
  assert.throws(() => parseTime('1:75'), /bad time "1:75"/)
  assert.throws(() => parseTime('soon'), /bad time "soon"/)
})
