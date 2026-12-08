import { describe, expect, it } from 'vitest'
import { withUnit } from './units.js'

describe('withUnit', () => {
  it('appends the unit for fields that have one', () => {
    expect(withUnit('dm')).toBe('dm (pc cm⁻³)')
    expect(withUnit('DM', 'dm')).toBe('DM (pc cm⁻³)')
    expect(withUnit('width')).toBe('width (ms)')
  })
  it('leaves unitless fields alone', () => {
    expect(withUnit('S/N', 'snr')).toBe('S/N')
    expect(withUnit('mjd')).toBe('mjd')
  })
})
