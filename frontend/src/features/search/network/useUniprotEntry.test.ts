import { describe, it, expect } from 'vitest'
import { parseUniprotEntry } from './useUniprotEntry'

describe('parseUniprotEntry', () => {
  it('pulls out organism, size, function and biological keywords', () => {
    expect(
      parseUniprotEntry({
        organism: { scientificName: 'Homo sapiens', commonName: 'Human' },
        sequence: { length: 393, molWeight: 43653 },
        comments: [{ commentType: 'FUNCTION', texts: [{ value: 'Tumour suppressor.' }] }],
        keywords: [
          { name: '3D-structure', category: 'Technical term' },
          { name: 'Apoptosis', category: 'Biological process' },
        ],
      })
    ).toEqual({
      organism: 'Homo sapiens (Human)',
      length: 393,
      mass: 43653,
      function: 'Tumour suppressor.',
      keywords: ['Apoptosis'],
      sequence: null,
      features: [],
    })
  })

  it('leaves out what the entry does not have', () => {
    expect(parseUniprotEntry({})).toEqual({
      organism: null,
      length: null,
      mass: null,
      function: null,
      keywords: [],
      sequence: null,
      features: [],
    })
  })

  it('reads the sequence and the features the structure tracks draw', () => {
    const entry = parseUniprotEntry({
      sequence: { value: 'MFQIPEF' },
      features: [
        { type: 'Region', description: 'Disordered', location: { start: { value: 1 }, end: { value: 105 } } },
        { type: 'Motif', description: 'BH3', location: { start: { value: 110 }, end: { value: 124 } } },
        { type: 'Binding site', ligand: { name: 'Zn(2+)' }, location: { start: { value: 3 }, end: { value: 3 } } },
        { type: 'Region', description: 'Interaction', location: { start: {}, end: { value: 9 } } },
        { type: 'Chain', location: { start: { value: 1 }, end: { value: 168 } } },
      ],
    })
    expect(entry.sequence).toBe('MFQIPEF')
    expect(entry.features).toEqual([
      { kind: 'disordered', start: 1, end: 105, description: 'Disordered' },
      { kind: 'motif', start: 110, end: 124, description: 'BH3' },
      { kind: 'binding', start: 3, end: 3, description: 'Zn(2+)' },
    ])
  })
})
