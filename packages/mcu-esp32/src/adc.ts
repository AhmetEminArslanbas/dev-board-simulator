/** Largest 12-bit SAR ADC reading. */
export const ADC_MAX_RAW = 4095;

/**
 * Characteristic of the classic ESP32 SAR ADC as ESP-IDF's line-fitting calibration sees it with the nominal eFuse
 * Vref of 1100 mV (the patched QEMU burns that Vref): readings are produced with its inverse, so analogRead matches a
 * real chip and analogReadMilliVolts returns the input voltage. Per ADC unit (1, 2) and attenuation (0, 2.5, 6, 11 dB):
 * mV = raw * floor(1100 * scale / 4096) / 65536 + offset.
 */
const VREF_MV = 1100;
const ATTEN_SCALE = [
  [57431, 76236, 105481, 196602],
  [57236, 76175, 105678, 197170],
];
const ATTEN_OFFSET_MV = [
  [75, 78, 107, 142],
  [63, 66, 89, 128],
];
/** 11 dB above this reading: the IDF lookup table (compression near full scale) instead of the line. */
const LUT_START_RAW = 2880;
const LUT_STEP_RAW = 64;
/** mV at raw 2944, 3008, ..., 4032 and 4095 (adc_cali_raw_to_voltage of esp32:esp32 3.3.x, Vref 1100 mV). */
const LUT_11DB_MV = [
  [2502, 2549, 2593, 2635, 2678, 2719, 2759, 2796, 2833, 2868, 2901, 2932, 2964, 2994, 3024, 3052, 3080, 3107, 3134],
  [2496, 2543, 2587, 2629, 2673, 2714, 2754, 2792, 2828, 2863, 2894, 2926, 2956, 2986, 3015, 3042, 3069, 3096, 3122],
];

const unitIndex = (unit: number): number => (unit === 2 ? 1 : 0);

function linearMv(raw: number, atten: number, unit: number): number {
  const u = unitIndex(unit);
  const coeff = Math.floor((VREF_MV * ATTEN_SCALE[u][atten & 3]) / 4096);
  return (raw * coeff) / 65536 + ATTEN_OFFSET_MV[u][atten & 3];
}

/** Voltage (mV) the core reports for a 12-bit reading (analogReadMilliVolts). */
export function adcMilliVolts(raw: number, atten: number, unit = 1): number {
  if ((atten & 3) !== 3 || raw <= LUT_START_RAW) return linearMv(raw, atten, unit);
  const table = LUT_11DB_MV[unitIndex(unit)];
  let x0 = LUT_START_RAW;
  let y0 = linearMv(LUT_START_RAW, atten, unit);
  for (let i = 0; i < table.length; i++) {
    const x1 = i === table.length - 1 ? ADC_MAX_RAW : LUT_START_RAW + LUT_STEP_RAW * (i + 1);
    if (raw <= x1) return y0 + ((table[i] - y0) * (raw - x0)) / (x1 - x0);
    [x0, y0] = [x1, table[i]];
  }
  return y0;
}

/** Input voltage (mV) at which the reading reaches ADC_MAX_RAW. */
export function adcFullScaleMv(atten: number, unit = 1): number {
  return adcMilliVolts(ADC_MAX_RAW, atten, unit);
}

/** 12-bit reading of `voltage` (V) at the given attenuation: the inverse of `adcMilliVolts`, clamped to 0..4095. */
export function adcRawFromVoltage(voltage: number, atten: number, unit = 1): number {
  const mv = voltage * 1000;
  let lo = 0;
  let hi = ADC_MAX_RAW;
  // Smallest reading at or above `mv` (the curve rises monotonically), then the nearer of it and its neighbour.
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (adcMilliVolts(mid, atten, unit) < mv) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && mv - adcMilliVolts(lo - 1, atten, unit) < adcMilliVolts(lo, atten, unit) - mv) return lo - 1;
  return lo;
}
