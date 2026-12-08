// Units for candidate fields that have them, shown in table headers and field names.
// mjd is a date scale and payload_size_bytes already names its unit, so neither is listed.
export const UNITS = {
  dm: 'pc cm⁻³',
  width: 'ms',
  timestamp_utc: 'ms since Unix epoch',
}

// "dm" -> "dm (pc cm⁻³)"; fields without a unit come back unchanged
export const withUnit = (label, key = label) => (UNITS[key] ? `${label} (${UNITS[key]})` : label)
